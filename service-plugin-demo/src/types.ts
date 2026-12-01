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

export type ServiceUserStatus = 'Dirty' | 'Acknowledged' | 'Established' | 'Failed'

// As returned by plugin_user_state (undefined if the user never activated us):
export type HydratedUserState = {
  activated: boolean,
  status: ServiceUserStatus,
  content: {
    settings_nuri: string,
    plugin_state: number[],
  },
}

export enum ServiceNames {
  ActivityPub = 'activity-pub',
  Email = 'email',
}
