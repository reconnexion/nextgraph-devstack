export type PluginStatus = 'Waiting' | 'Enabled' | 'Denied'

export function assertIsPluginStatus(s: unknown): asserts s is PluginStatus {
  if (s !== 'Waiting' && s !== 'Enabled' && s !== 'Denied') {
    throw new Error('TODO: go back in time and murder the inventor of runtime type checking')
  }
}

// As serialized by the SDK:
export type PubKey =
  | { Ed25519PubKey: number[] }
  | { X25519PubKey: number[] }

// The string form expected by session_headless_start:
export function userIdToString(id: PubKey): string {
  const [tag, key] = 'Ed25519PubKey' in id ? [0, id.Ed25519PubKey] : [1, id.X25519PubKey]
  return Buffer.from([tag, ...key].reverse()).toString('base64url')
}

export type UserId = PubKey

export type PluginUser = {
  user_id: UserId,
  settings_nuri: string,
}

// As returned by plugin_user_state (undefined if the user never activated us):
export type HydratedUserState = {
  activated: boolean,
  dirty: boolean,
  content: {
    settings_nuri: string,
    plugin_state: number[],
  },
}

export enum ServiceNames {
  ActivityPub = 'activity-pub',
  Email = 'email',
}

export function assertIsPluginUser(u: unknown): asserts u is PluginUser {
  const p = u as Partial<PluginUser> | null
  if (typeof p?.user_id !== 'object' || typeof p.settings_nuri !== 'string') {
    throw new Error('Not a PluginUser')
  }
}
