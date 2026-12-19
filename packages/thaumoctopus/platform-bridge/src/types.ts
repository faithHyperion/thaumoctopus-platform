/** Wire types shared by the Platform Bridge Host service and the Workbench client. */

/** Control Plane account the Workbench displays and gates on. */
export interface ControlPlaneUser {
  readonly id: number
  readonly email: string
  readonly plan: string
  readonly role: string
  readonly status: string
}

/** One catalog entry offered by the Control Plane registry. */
export interface CatalogItem {
  readonly pluginId: string
  readonly packageName: string
  readonly displayName: string
  readonly description: string
  readonly icon: string
  readonly version: string
  readonly channel: string
  readonly minDsh: string
  readonly categories: readonly string[]
  readonly plans: readonly string[]
  readonly state: string
  readonly releaseNotes: string
}

/** Short-lived registry credential authorizing one install or update. */
export interface InstallGrant {
  readonly pluginId: string
  readonly packageName: string
  readonly version: string
  readonly registryUrl: string
  readonly token: string
  readonly expiresAt: string
  readonly expiresIn: number
}

/** One published version of a catalog plugin. */
export interface PluginVersionInfo {
  readonly version: string
  readonly channel: string
  readonly releaseNotes: string
  readonly minDsh: string
  readonly size: number
  readonly createdAt: string
}

/** Login session persisted in the credentials store. */
export interface PlatformBridgeSession {
  readonly accessToken: string
  readonly refreshToken: string
  readonly user: ControlPlaneUser
}

/** Result of the bridge state read: the signed-in user, or null when anonymous. */
export interface PlatformBridgeState {
  readonly user: ControlPlaneUser | null
}
