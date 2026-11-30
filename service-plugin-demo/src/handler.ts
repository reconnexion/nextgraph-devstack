import ng from '@ng-org/nextgraph'
import {
  type PluginStatus, type PluginUser, type PubKey, type HydratedUserState,
  assertIsPluginStatus, assertIsPluginUser, userIdToString, ServiceNames,
} from './types'

type Response = any // TODO

let currentStatus: PluginStatus = 'Waiting'

type Caller = { User: PubKey } | { Plugin: string }

// Requests from users ({User: id}) or other plugins ({Plugin: name}):
export async function requestHandler(
  caller: Caller, serviceName: string, request: any,
): Promise<Response> {
  console.log('requestHandler: got request=', request, 'for', serviceName, 'from', caller)
  if (request?.method === 'settingsSubmitted' && 'User' in caller) {
    return settingsSubmitted(serviceName, userIdToString(caller.User))
  }
  return { ok: false, error: 'Unsupported request' }
}

export function statusChange(serviceName: string, newStatus: PluginStatus): void {
  if (currentStatus !== newStatus) {
    console.info('New status for', serviceName, ':', newStatus)
    currentStatus = newStatus
    // TODO: if we are now disabled, clear all the configs
  }
}

const PREFIX = 'did:ng:z:'

type Settings = Record<string, string | number | boolean>

// The rdf:type of the settings, and their initial values:
function settingsSchemaOfService(serviceName: string): { type: string, defaults: Settings } {
  switch (serviceName) {
    case ServiceNames.ActivityPub:
      return {
        type: 'ActivityPubConfig',
        defaults: {
          webId: '',
          _status: 'Enter the desired web-id',
          _ok: false,
        },
      }
    case ServiceNames.Email:
      return {
        type: 'EmailConfig',
        defaults: {
          serverHostname: '',
          serverPort: 0,
          login: '',
          password: '',
          _status: 'What\'s your server and identity there?',
          _ok: false,
        },
      }
  }
  throw new Error(`Unknown settings for service ${serviceName}`)
}

type StoredSettings = { subject: string, values: Record<string, string> }

// Returns null if the document holds no settings yet:
async function readSettings(
  serviceName: string, sessionId: number, nuri: string,
): Promise<StoredSettings | null> {
  const { type } = settingsSchemaOfService(serviceName)
  const res = await ng.sparql_query(
    sessionId,
    `SELECT ?s ?p ?o WHERE { ?s a <${PREFIX}${type}> ; ?p ?o }`,
    undefined,
    nuri,
  )
  type Binding = { s: { value: string }, p: { value: string }, o: { value: string } }
  const bindings: Binding[] = res.results.bindings
  if (bindings.length === 0) return null
  return {
    subject: bindings[0].s.value,
    values: Object.fromEntries(bindings
      .filter(({ p }) => p.value.startsWith(PREFIX))
      .map(({ p, o }) => [p.value.slice(PREFIX.length), o.value])),
  }
}

// What's wrong with those settings, or null if nothing is:
function settingsProblem(serviceName: string, values: Record<string, string>): string | null {
  switch (serviceName) {
    case ServiceNames.ActivityPub:
      return /^https?:\/\/\S+$/.test(values.webId ?? '') ? null : 'The web-id must be an HTTP URL'
    case ServiceNames.Email: {
      const missing = ['serverHostname', 'login', 'password'].filter((name) => !values[name])
      if (missing.length > 0) return `Missing: ${missing.join(', ')}`
      const port = Number(values.serverPort)
      return port >= 1 && port <= 65535 ? null : 'Invalid server port'
    }
  }
  throw new Error(`Unknown settings for service ${serviceName}`)
}

async function writeStatus(
  sessionId: number, nuri: string, subject: string, status: string, ok: boolean,
): Promise<void> {
  const updates = Object.entries({ _status: status, _ok: ok }).map(([name, value]) => {
    const triple = `<${subject}> <${PREFIX}${name}>`
    return `DELETE WHERE { ${triple} ?o } ; INSERT DATA { ${triple} ${JSON.stringify(value)} }`
  })
  await ng.sparql_update(sessionId, updates.join(' ; '), nuri)
}

async function writeDefaultSettings(
  serviceName: string, sessionId: number, nuri: string,
): Promise<void> {
  const { type, defaults } = settingsSchemaOfService(serviceName)
  // JSON literals of strings, numbers and booleans are also valid SPARQL ones:
  const properties = Object.entries(defaults)
    .map(([name, value]) => `<${PREFIX}${name}> ${JSON.stringify(value)}`)
  // <> is the document itself
  await ng.sparql_update(
    sessionId,
    `INSERT DATA { <> a <${PREFIX}${type}> ; ${properties.join(' ; ')} . }`,
    nuri,
  )
}

// Run `f` within a session impersonating that user:
async function withSession<T>(userId: string, f: (sessionId: number) => Promise<T>): Promise<T> {
  const { session_id: sessionId } = await ng.session_headless_start(userId)
  try {
    return await f(sessionId)
  } finally {
    await ng.session_headless_stop(sessionId, false)
  }
}

// Check the settings of that user, and report in the settings document:
async function settingsSubmitted(serviceName: string, userId: string): Promise<Response> {
  const userState: HydratedUserState | undefined = await ng.plugin_user_state(userId)
  if (!userState?.activated) {
    return { ok: false, error: 'Service not activated' }
  }
  const nuri = userState.content.settings_nuri

  return withSession(userId, async (sessionId) => {
    const settings = await readSettings(serviceName, sessionId, nuri)
    if (settings === null) {
      return { ok: false, error: 'No settings found' }
    }
    const problem = settingsProblem(serviceName, settings.values)
    const status = problem ?? 'All set!'
    await writeStatus(sessionId, nuri, settings.subject, status, problem === null)
    return { ok: problem === null }
  })
}

async function activated(serviceName: string, pluginUser: PluginUser): Promise<void> {
  const userId = userIdToString(pluginUser.user_id)
  const nuri = pluginUser.settings_nuri
  console.log('Yay! User', userId, 'activated us! Settings in:', nuri)

  await withSession(userId, async (sessionId) => {
    const settings = await readSettings(serviceName, sessionId, nuri)
    if (settings === null) {
      console.log('Writing the initial settings of', userId)
      await writeDefaultSettings(serviceName, sessionId, nuri)
    } else {
      console.log('Keeping the former settings of', userId, ':', settings.values)
    }
  })
}

function deactivated(serviceName: string, pluginUser: PluginUser): void {
  const userId = userIdToString(pluginUser.user_id)
  console.log('Oh no! User', userId, 'deactivated us from', serviceName)
}

// Notifications from the broker, such as {StatusChange: 'Enabled'}:
export function notifyHandler(serviceName: string, notification: any): void {
  console.log('notifyHandler: got notification=', notification, ' for ', serviceName)
  const failed = (e: unknown) => console.error('notifyHandler:', serviceName, ':', e)
  if ('StatusChange' in notification) {
    assertIsPluginStatus(notification.StatusChange)
    statusChange(serviceName, notification.StatusChange)
  } else if ('ActivatedForUser' in notification) {
    assertIsPluginUser(notification.ActivatedForUser)
    activated(serviceName, notification.ActivatedForUser).catch(failed)
  } else if ('DeactivatedForUser' in notification) {
    assertIsPluginUser(notification.DeactivatedForUser)
    deactivated(serviceName, notification.DeactivatedForUser)
  } else {
    console.error('notifyHandler: unknown notification (', notification, ') for ', serviceName)
  }
}
