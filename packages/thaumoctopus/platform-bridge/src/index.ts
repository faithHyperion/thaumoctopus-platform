/**
 * Thaumoctopus Platform Bridge: owns the Workbench login state on the Host and
 * forwards Control Plane requests on its behalf, so the browser Client never
 * holds tokens or talks to the Control Plane directly (which the packaged
 * Desktop build cannot do cross-origin).
 *
 * The session lives in the credentials store under a fixed grant key; rotated
 * tokens replace the record in place. Requests carry the bearer token and
 * refresh once on a 401 before failing.
 */
import { type Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-credentials'
import { credentialKey } from '@deepseek-ai/dsh-credentials'
import Schema from '@deepseek-ai/schemastery'
import { Remote, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
import { z } from 'zod'
import type {
  CatalogItem, ControlPlaneUser, InstallGrant, PlatformBridgeSession, PlatformBridgeState, PluginVersionInfo,
} from './types.ts'

export type * from './types.ts'

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** Workbench login state and Control Plane request bridge. */
    platformBridge: PlatformBridge
  }
}

/** Credential record holding the persisted Control Plane session. */
const SESSION_KEY = credentialKey('thaumoctopus-platform-bridge', 'default')

const sessionSchema = z.object({
  accessToken: z.string(),
  refreshToken: z.string(),
  user: z.object({
    id: z.number(),
    email: z.string(),
    plan: z.string(),
    role: z.string(),
    status: z.string(),
  }),
})

interface ErrorResponse {
  readonly error?: { readonly message?: string }
}

/** Resolved plugin configuration. */
export interface Config {
  /** Base URL of the Thaumoctopus Control Plane. */
  controlPlaneUrl: string
}

/** Host-side bridge between the Workbench client and the Control Plane. */
export class PlatformBridge extends TypertRemoteService {
  static inject = ['credentials']
  static Config: Schema<Partial<Config>, Config> = Schema.object({
    controlPlaneUrl: Schema.string()
      .description('Base URL of the Thaumoctopus Control Plane')
      .default('http://152.136.247.136:52001'),
  })

  private readonly controlPlaneUrl: string

  constructor(ctx: Context, config: Config) {
    super(ctx, 'platformBridge')
    this.controlPlaneUrl = config.controlPlaneUrl.replace(/\/+$/, '')
  }

  /**
   * Read the persisted login state.
   * @returns the signed-in user, or null when no session is stored.
   */
  @Remote
  async getState(): Promise<PlatformBridgeState> {
    const session = await this.readSession()
    return { user: session?.user ?? null }
  }

  /**
   * Sign in against the Control Plane and persist the returned session.
   * @param email - account email.
   * @param password - account password.
   * @returns the signed-in user.
   */
  @Remote
  async login(email: string, password: string): Promise<ControlPlaneUser> {
    const session = await this.postSession('/v1/auth/login', { email, password })
    await this.writeSession(session)
    return session.user
  }

  /**
   * End the session: best-effort server logout, then drop the stored record.
   */
  @Remote
  async logout(): Promise<void> {
    const session = await this.readSession()
    if (session === undefined) return
    await this.post('/v1/auth/logout', { refreshToken: session.refreshToken }).catch(() => undefined)
    await this.ctx.credentials.deleteRecord(SESSION_KEY)
  }

  /**
   * List the plugin catalog for the signed-in user.
   * @returns the catalog entries.
   */
  @Remote
  async catalog(): Promise<readonly CatalogItem[]> {
    const answer = await this.request<{ readonly items?: readonly CatalogItem[] }>('/v1/workbench/catalog')
    return answer.items ?? []
  }

  /**
   * List published versions of one plugin.
   * @param pluginId - catalog plugin id.
   * @returns the version entries, newest handling owned by the Control Plane.
   */
  @Remote
  async pluginVersions(pluginId: string): Promise<readonly PluginVersionInfo[]> {
    const answer = await this.request<{ readonly versions?: readonly PluginVersionInfo[] }>(
      `/v1/workbench/plugins/${encodeURIComponent(pluginId)}/versions`,
    )
    return answer.versions ?? []
  }

  /**
   * Mint a short-lived registry credential for one install or update.
   * @param pluginId - catalog plugin id.
   * @param version - version to grant.
   * @returns the registry grant.
   */
  @Remote
  async installGrant(pluginId: string, version: string): Promise<InstallGrant> {
    return this.request<InstallGrant>('/v1/registry/install-grants', {
      method: 'POST',
      body: JSON.stringify({ pluginId, version }),
    })
  }

  private async request<T>(path: string, init: RequestInit = {}, refreshOnUnauthorized = true): Promise<T> {
    const session = await this.readSession()
    const headers = new Headers(init.headers)
    if (init.body !== undefined && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json')
    if (session !== undefined && !headers.has('Authorization')) headers.set('Authorization', `Bearer ${session.accessToken}`)
    const response = await fetch(this.controlPlaneUrl + path, { ...init, headers })
    if (response.status === 401 && refreshOnUnauthorized && session !== undefined) {
      await this.refresh(session)
      return this.request<T>(path, init, false)
    }

    const payload = await response.json().catch(() => null) as (T & ErrorResponse) | null
    if (!response.ok) throw new Error(payload?.error?.message ?? 'Control Plane request failed')
    return payload as T
  }

  private async refresh(session: PlatformBridgeSession): Promise<void> {
    const next = await this.postSession('/v1/auth/refresh', { refreshToken: session.refreshToken })
    await this.writeSession(next)
  }

  private async postSession(path: string, body: object): Promise<PlatformBridgeSession> {
    const payload = await this.post<PlatformBridgeSession>(path, body)
    const parsed = sessionSchema.safeParse(payload)
    if (!parsed.success) throw new Error('The Control Plane returned an invalid session')
    return parsed.data
  }

  private async post<T>(path: string, body: object): Promise<T> {
    return this.request<T>(path, { method: 'POST', body: JSON.stringify(body) }, false)
  }

  private async readSession(): Promise<PlatformBridgeSession | undefined> {
    const record = await this.ctx.credentials.readRecord(SESSION_KEY)
    if (record === undefined || record.kind !== 'grant') return undefined
    const parsed = sessionSchema.safeParse(record.payload)
    return parsed.success ? parsed.data : undefined
  }

  private async writeSession(session: PlatformBridgeSession): Promise<void> {
    await this.ctx.credentials.modifyRecord(SESSION_KEY, () => Promise.resolve({ kind: 'grant' as const, payload: session }))
  }
}

export default PlatformBridge
