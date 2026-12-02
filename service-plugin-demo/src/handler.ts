import ng from '@ng-org/nextgraph'
import {
  type PluginStatus, type PubKey, type HydratedUserState,
  assertIsPluginStatus, ServiceNames,
} from './types'

type Response = any // TODO

let currentStatus: PluginStatus = 'Waiting'

type Caller = 'Broker' | { User: PubKey } | { Plugin: string }

// Requests from the broker, users ({User: id}) or other plugins ({Plugin: name}):
export async function requestHandler(
  caller: Caller, serviceName: string, request: any,
): Promise<Response> {
  console.log('requestHandler: got request=', request, 'for', serviceName, 'from', caller)
  if (caller === 'Broker') {
    switch (request?.method) {
      case 'statusChange':
        assertIsPluginStatus(request.status)
        statusChange(serviceName, request.status)
        return { ok: true }
      // The user (de)activated us or edited their settings:
      case 'userStateChanged':
        await configure(serviceName, request.user_id)
        return { ok: true }
    }
  }
  return { ok: false, error: 'Unsupported request' }
}

export function statusChange(serviceName: string, newStatus: PluginStatus): void {
  if (currentStatus !== newStatus) {
    console.info('New status for', serviceName, ':', newStatus)
    currentStatus = newStatus
    if (newStatus === 'Enabled') {
      catchUp(serviceName).catch((e) => console.error('catchUp:', e))
    }
    // TODO: if we are now disabled, clear all the configs
  }
}

// Handle what happened while we were not serving: new activations, deactivations, edited
// settings, and the work that was interrupted (users still Acknowledged):
async function catchUp(serviceName: string): Promise<void> {
  const userIds: string[] = await ng.plugin_list_pending_users()
  console.info('Catching up with', userIds.length, 'pending users')
  for (const userId of userIds) {
    await configure(serviceName, userId).catch((e) => console.error('catchUp:', userId, ':', e))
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

// What's wrong with those settings, or null if nothing is
function settingsProblem(serviceName: string, values: Record<string, string>): string | null {
  // A field is filled in once it differs from its initial value:
  const missing = Object.entries(settingsSchemaOfService(serviceName).defaults)
    .filter(([name, initial]) =>
      !name.startsWith('_') && [undefined, '', String(initial)].includes(values[name]))
    .map(([name]) => name)
  if (missing.length > 0) return `Please fill in: ${missing.join(', ')}`

  if (serviceName === ServiceNames.ActivityPub && !/^https?:\/\/\S+$/.test(values.webId!)) {
    return 'The web-id must be an HTTP URL'
  }
  return null
}

async function writeStatus(
  sessionId: number, nuri: string, subject: string, status: string,
): Promise<void> {
  const triple = `<${subject}> <${PREFIX}_status>`
  await ng.sparql_update(
    sessionId,
    `DELETE WHERE { ${triple} ?o } ; INSERT DATA { ${triple} ${JSON.stringify(status)} }`,
    nuri,
  )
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

// Tasks of a same user must not overlap, or an older one could have the last word:
const queues = new Map<string, Promise<unknown>>()

function serialized(userId: string, task: () => Promise<void>): Promise<void> {
  const next = (queues.get(userId) ?? Promise.resolve()).catch(() => {}).then(task)
  queues.set(userId, next)
  return next
}

// Report the outcome in the settings document and in the user-state:
async function conclude(
  userId: string, sessionId: number, nuri: string, subject: string,
  message: string, established: boolean,
): Promise<void> {
  await writeStatus(sessionId, nuri, subject, message)
  // Refused if the user changed the settings meanwhile, then we will be called again:
  await ng.plugin_set_user_state(userId, established ? 'Established' : 'Failed')
}

// The email service pretends to need that long, then succeeds or fails at random:
const EMAIL_SETUP_MS = 30_000

// Counts the configurations of each user, to abandon the outdated ones:
const generations = new Map<string, number>()

function finishEmailSetupLater(serviceName: string, userId: string, generation: number): void {
  const finish = () => serialized(userId, async () => {
    if (generations.get(userId) !== generation) return
    const userState: HydratedUserState | undefined = await ng.plugin_user_state(userId)
    // The user may have deactivated us or changed the settings meanwhile:
    if (!userState?.activated || userState.status !== 'Acknowledged') return
    const nuri = userState.content.settings_nuri

    await withSession(userId, async (sessionId) => {
      const settings = await readSettings(serviceName, sessionId, nuri)
      if (settings === null) return
      const established = Math.random() < 0.5
      await conclude(userId, sessionId, nuri, settings.subject,
        established ? 'All set!' : 'Cannot reach your mail server', established)
    })
  })
  setTimeout(() => {
    finish().catch((e) => console.error('finishEmailSetup:', userId, ':', e))
  }, EMAIL_SETUP_MS)
}

// Act according to the current user-state: look at the settings of that user, write
// the initial ones if there are none, and report in the document and the user-state:
function configure(serviceName: string, userId: string): Promise<void> {
  return serialized(userId, async () => {
    const userState: HydratedUserState | undefined = await ng.plugin_user_state(userId)
    if (!userState?.activated) {
      console.log('Not (or no longer) activated by', userId)
      return
    }
    const nuri = userState.content.settings_nuri

    const generation = (generations.get(userId) ?? 0) + 1
    generations.set(userId, generation)

    // Acknowledge before reading, so that no later change goes unnoticed:
    await ng.plugin_set_user_state(userId, 'Acknowledged')

    await withSession(userId, async (sessionId) => {
      const settings = await readSettings(serviceName, sessionId, nuri)
      if (settings === null) {
        console.log('Writing the initial settings of', userId)
        await writeDefaultSettings(serviceName, sessionId, nuri)
        await ng.plugin_set_user_state(userId, 'Failed')
        return
      }
      const problem = settingsProblem(serviceName, settings.values)
      if (problem === null && serviceName === ServiceNames.Email) {
        // Stay Acknowledged for now:
        await writeStatus(sessionId, nuri, settings.subject, 'Working on it…')
        finishEmailSetupLater(serviceName, userId, generation)
      } else {
        await conclude(userId, sessionId, nuri, settings.subject,
          problem ?? 'All set!', problem === null)
      }
    })
  })
}
