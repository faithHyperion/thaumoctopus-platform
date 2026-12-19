/** Control Plane access for the Workbench, forwarded through the Platform Bridge. */

import type { Context } from '@deepseek-ai/cordis'
// Type-only: pulls the Remote Context merge (`ctx.remote`).
import type {} from '@deepseek-ai/dsh-api-remotes/client'
import type { RemoteResult } from '@deepseek-ai/dsh-typert-protocol'
// Type-only: pulls the Platform Bridge namespace merge (`ctx.remote.platformBridge`).
import type {} from '@thaumoctopus/platform-bridge/remote'
import type {
  CatalogItem, ControlPlaneUser, InstallGrant, PluginVersionInfo,
} from '@thaumoctopus/platform-bridge/types'

export type { CatalogItem, ControlPlaneUser, InstallGrant, PluginVersionInfo }

/** The Platform Bridge Remote namespace as exposed on the Client Context. */
export type PlatformBridgeRemote = Context['remote']['platformBridge']

/**
 * Typed client for the Thaumoctopus Control Plane. The Host-side Platform
 * Bridge owns the session and signs every request; this client only caches
 * the signed-in user for the synchronous display reads.
 */
export class ControlPlaneClient {
  private user: ControlPlaneUser | undefined

  constructor(private readonly bridge: PlatformBridgeRemote) {}

  currentUser(): ControlPlaneUser | undefined {
    return this.user
  }

  hasSession(): boolean {
    return this.user !== undefined
  }

  /**
   * Read the persisted Host-side session so the page can open signed in.
   * @returns the signed-in user, or undefined when anonymous.
   */
  async restore(): Promise<ControlPlaneUser | undefined> {
    const state = await this.call(() => this.bridge.getState())
    this.user = state.user ?? undefined
    return this.user
  }

  /**
   * Sign in through the bridge and cache the returned user.
   * @param email - account email.
   * @param password - account password.
   * @returns the signed-in user.
   */
  async login(email: string, password: string): Promise<ControlPlaneUser> {
    const user = await this.call(() => this.bridge.login(email, password))
    this.user = user
    return user
  }

  /**
   * End the session on the Host and clear the cached user.
   */
  async logout(): Promise<void> {
    await this.call(() => this.bridge.logout())
    this.user = undefined
  }

  /**
   * List the plugin catalog.
   * @returns the catalog entries.
   */
  async catalog(): Promise<readonly CatalogItem[]> {
    return this.call(() => this.bridge.catalog())
  }

  /**
   * List published versions of one plugin.
   * @param pluginId - catalog plugin id.
   * @returns the version entries.
   */
  async pluginVersions(pluginId: string): Promise<readonly PluginVersionInfo[]> {
    return this.call(() => this.bridge.pluginVersions(pluginId))
  }

  /**
   * Mint a short-lived registry credential for one install or update.
   * @param pluginId - catalog plugin id.
   * @param version - version to grant.
   * @returns the registry grant.
   */
  async installGrant(pluginId: string, version: string): Promise<InstallGrant> {
    return this.call(() => this.bridge.installGrant(pluginId, version))
  }

  private async call<T>(invoke: () => Promise<RemoteResult<T>>): Promise<T> {
    const result = await invoke()
    if (!result.ok) throw new Error(result.error.message)
    return result.value
  }
}
