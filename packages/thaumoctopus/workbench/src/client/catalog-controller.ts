/** State and actions connecting the Workbench catalog to the Control Plane and Plugin Manager. */

import { createSnapshotStore, type SnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { HostObservable } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { PluginInstallRequestId } from '@deepseek-ai/dsh-api-remotes/client'
import { randomUUID } from '@deepseek-ai/dsh-util-crypto'
import type { CatalogItem, ControlPlaneClient, ControlPlaneUser, PluginVersionInfo } from './control-plane.ts'
import type { HostSupervisorStatus } from './supervisor.ts'

export interface InstallBundleCall {
  (
    spec: string,
    options: {
      registry?: string
      authToken?: string
      saveExact?: boolean
      requestId?: PluginInstallRequestId
      approvedBuilds?: string[]
    },
  ): Promise<InstallBundleResult>
}

export interface ListBundlesCall {
  (): Promise<RemoteListResult<readonly InstalledBundle[]>>
}

export interface UpdateBundleCall {
  (
    name: string,
    version: string,
    options: {
      registry?: string
      authToken?: string
      restoreAuthToken?: string
      requestId?: PluginInstallRequestId
      approvedBuilds?: string[]
    },
  ): Promise<RemoteUpdateResult>
}

export interface SetBundleEnabledCall {
  (name: string, enabled: boolean): Promise<RemoteChangeResult>
}

export interface RemoveBundleCall {
  (name: string): Promise<RemoteChangeResult>
}

export interface InstalledBundle {
  readonly name: string
  readonly installed: boolean
  readonly version?: string
  readonly enabled: boolean
}

export interface InstalledPluginState {
  readonly version: string
  readonly enabled: boolean
}

export interface RemoteListResult<T> {
  readonly ok: boolean
  readonly value?: T
  readonly error?: { readonly message?: string }
}

export interface RemoteChangeResult {
  readonly ok: boolean
  readonly value?: {
    readonly application?: 'applied' | 'restart-required' | 'failed' | 'cancelled' | 'overridden'
    readonly error?: { readonly code?: string; readonly diagnostic?: string }
    readonly pendingBuilds?: readonly string[]
  }
  readonly error?: { readonly message?: string }
}

export interface RemoteUpdateResult {
  readonly ok: boolean
  readonly value?: {
    readonly from: string
    readonly to: string
    readonly result: {
      readonly application?: 'applied' | 'restart-required' | 'failed' | 'cancelled' | 'overridden'
      readonly error?: { readonly code?: string; readonly diagnostic?: string }
      readonly pendingBuilds?: readonly string[]
    }
    readonly restore?: {
      readonly application?: 'applied' | 'restart-required' | 'failed' | 'cancelled' | 'overridden'
    }
  }
  readonly error?: { readonly message?: string }
}

export type InstallBundleResult =
  | {
    readonly ok: true
    readonly value: {
      readonly application?: 'applied' | 'restart-required' | 'failed' | 'cancelled' | 'overridden'
      readonly error?: { readonly code?: string; readonly diagnostic?: string }
      readonly warnings?: readonly string[]
      readonly pendingBuilds?: readonly string[]
    }
  }
  | { readonly ok: false; readonly error: { readonly message?: string } }

export type WorkbenchCatalogStatus = 'anonymous' | 'loading' | 'ready' | 'error'
export type WorkbenchOperationType = 'install' | 'update' | 'enable' | 'disable' | 'uninstall'
export type WorkbenchOperationPhase =
  | 'running'
  | 'applying'
  | 'verifying'
  | 'restarting-host'
  | 'reconnecting'
  | 'applied'
  | 'restart-required'
  | 'failed'
export type WorkbenchPackageAction = 'install' | 'update' | 'installed'

/** Host restart controls injected so tests can observe the apply flow. */
export interface WorkbenchRestartControls {
  readonly restartHost: () => Promise<void>
  readonly hostStatus: () => Promise<HostSupervisorStatus>
  readonly reloadPage: () => void
  readonly waitMs?: (ms: number) => Promise<void>
}

/** Verification state that must survive the page reload after a restart. */
interface PendingVerify {
  readonly pluginId: string
  readonly packageName: string
  readonly targetVersion: string
  readonly type: WorkbenchOperationType
  readonly startedAt: number
}

/** An install / update stalled waiting for the user to approve pnpm scripts. */
export interface WorkbenchBuildApproval {
  readonly pluginId: string
  readonly operationType: Extract<WorkbenchOperationType, 'install' | 'update'>
  readonly pendingBuilds: readonly string[]
  readonly requestId: PluginInstallRequestId
  /** Retry plan — approved scripts are appended to this on allow. */
  readonly retry: BuildApprovalRetry
}

/** Call parameters to replay once the user approves the scripts. */
export type BuildApprovalRetry =
  | {
    readonly kind: 'install'
    readonly spec: string
    readonly registry?: string
    readonly authToken?: string
    readonly saveExact?: boolean
  }
  | {
    readonly kind: 'update'
    readonly name: string
    readonly version: string
    readonly registry?: string
    readonly authToken?: string
    readonly restoreAuthToken?: string
  }

const PENDING_VERIFY_KEY = 'thaumoctopus.workbench.pendingVerify'
const PENDING_VERIFY_TIMEOUT_MS = 120_000

export interface WorkbenchOperationState {
  readonly type: WorkbenchOperationType
  readonly phase: WorkbenchOperationPhase
}

export interface WorkbenchLogRun {
  readonly jobId: string
  readonly command: string
  readonly cwd: string
  readonly output: string
  readonly exitCode?: number | null
}

export interface WorkbenchInstallLogChunk {
  readonly requestId?: PluginInstallRequestId
  readonly jobId: string
  readonly argv: readonly string[]
  readonly cwd: string
  readonly stream: 'stdout' | 'stderr'
  readonly text: string
  readonly exitCode?: number | null
}

export interface WorkbenchCatalogState {
  readonly status: WorkbenchCatalogStatus
  readonly user: ControlPlaneUser | undefined
  readonly items: readonly CatalogItem[]
  readonly message: string | undefined
  readonly operationStates: Readonly<Record<string, WorkbenchOperationState>>
  readonly installedStates: Readonly<Record<string, InstalledPluginState>>
  readonly selectedPluginId: string | undefined
  readonly versionHistories: Readonly<Record<string, readonly PluginVersionInfo[]>>
  readonly logs: Readonly<Record<string, readonly WorkbenchLogRun[]>>
  readonly pendingApproval: WorkbenchBuildApproval | undefined
}

const INITIAL: WorkbenchCatalogState = {
  status: 'anonymous',
  user: undefined,
  items: [],
  message: undefined,
  operationStates: {},
  installedStates: {},
  selectedPluginId: undefined,
  versionHistories: {},
  logs: {},
  pendingApproval: undefined,
}

export class WorkbenchCatalogController {
  private readonly store: SnapshotStore<WorkbenchCatalogState>
  private readonly activeRequests = new Map<string, string>()
  private refreshing = false

  constructor(
    private readonly client: ControlPlaneClient,
    private readonly installBundle: InstallBundleCall,
    private readonly listBundles: ListBundlesCall,
    private readonly updateBundle: UpdateBundleCall,
    private readonly setBundleEnabled: SetBundleEnabledCall,
    private readonly removeBundle: RemoveBundleCall,
    private readonly restart?: WorkbenchRestartControls,
    private readonly storage?: Pick<Storage, 'getItem' | 'removeItem' | 'setItem'>,
  ) {
    this.store = createSnapshotStore<WorkbenchCatalogState>({
      ...INITIAL,
      user: client.currentUser(),
      status: client.hasSession() ? 'loading' : 'anonymous',
    })
    const pending = this.readPendingVerify()
    if (pending !== undefined) {
      this.store.set({
        ...this.store.getSnapshot(),
        operationStates: { [pending.pluginId]: { type: pending.type, phase: 'verifying' } },
      })
    }
  }

  face(): {
    hooks: { catalog: HostObservable<WorkbenchCatalogState> }
    login: (email: string, password: string) => Promise<void>
    logout: () => Promise<void>
    refresh: () => Promise<void>
    install: (item: CatalogItem) => Promise<void>
    update: (item: CatalogItem) => Promise<void>
    setEnabled: (item: CatalogItem, enabled: boolean) => Promise<void>
    uninstall: (item: CatalogItem) => Promise<void>
    select: (pluginId: string | undefined) => Promise<void>
    confirmRestart: (item: CatalogItem) => Promise<void>
    approveBuilds: () => Promise<void>
    cancelBuilds: () => Promise<void>
  } {
    return {
      hooks: { catalog: this.store },
      login: (email, password) => this.login(email, password),
      logout: () => this.logout(),
      refresh: () => this.refresh(),
      install: item => this.install(item),
      update: item => this.update(item),
      setEnabled: (item, enabled) => this.setEnabled(item, enabled),
      uninstall: item => this.uninstall(item),
      select: pluginId => this.select(pluginId),
      confirmRestart: item => this.confirmRestart(item),
      approveBuilds: () => this.approveBuilds(),
      cancelBuilds: () => this.cancelBuilds(),
    }
  }

  appendLog(chunk: WorkbenchInstallLogChunk): void {
    if (chunk.requestId === undefined) return
    const pluginId = this.activeRequests.get(chunk.requestId)
    if (pluginId === undefined) return

    const logs = [...(this.store.getSnapshot().logs[pluginId] ?? [])]
    const index = logs.findIndex(run => run.jobId === chunk.jobId)
    const settled = chunk.exitCode === undefined ? {} : { exitCode: chunk.exitCode }
    if (index === -1) {
      logs.push({
        jobId: chunk.jobId,
        command: chunk.argv.join(' '),
        cwd: chunk.cwd,
        output: chunk.text,
        ...settled,
      })
    } else {
      const run = logs[index] as WorkbenchLogRun
      logs[index] = { ...run, output: run.output + chunk.text, ...settled }
    }
    this.patch({ logs: { ...this.store.getSnapshot().logs, [pluginId]: logs } })
  }

  private async login(email: string, password: string): Promise<void> {
    this.store.set({ ...INITIAL, status: 'loading' })
    try {
      const user = await this.client.login(email, password)
      const [items, installedStates] = await Promise.all([this.client.catalog(), this.readInstalledStates()])
      this.store.set({ ...INITIAL, status: 'ready', user, items, installedStates })
    } catch (error) {
      this.store.set({ ...INITIAL, status: 'error', message: messageOf(error) })
    }
  }

  private async logout(): Promise<void> {
    await this.client.logout()
    this.activeRequests.clear()
    this.store.set(INITIAL)
  }

  private async refresh(): Promise<void> {
    if (!this.client.hasSession() || this.refreshing) return
    this.refreshing = true
    this.patch({ status: 'loading', message: undefined })
    try {
      const user = this.client.currentUser()
      if (user === undefined) throw new Error('The Workbench session is unavailable')
      const [items, installedStates] = await Promise.all([this.client.catalog(), this.readInstalledStates()])
      const pending = this.readPendingVerify()
      this.patch(pending === undefined
        ? { status: 'ready', user, items, installedStates }
        : { status: 'ready', user, items, installedStates, ...this.settlePendingVerify(pending, installedStates) })
    } catch (error) {
      this.patch({ status: 'error', message: messageOf(error) })
    } finally {
      this.refreshing = false
    }
  }

  private async select(pluginId: string | undefined): Promise<void> {
    this.patch({ selectedPluginId: pluginId })
    if (pluginId === undefined || this.store.getSnapshot().versionHistories[pluginId] !== undefined) return
    try {
      const versions = await this.client.pluginVersions(pluginId)
      this.patch({ versionHistories: { ...this.store.getSnapshot().versionHistories, [pluginId]: versions } })
    } catch (error) {
      this.patch({ message: messageOf(error) })
    }
  }

  private async confirmRestart(item: CatalogItem): Promise<void> {
    const operation = this.store.getSnapshot().operationStates[item.pluginId]
    await this.applyPendingRestart(item, operation?.type ?? 'update')
  }

  private async applyPendingRestart(item: CatalogItem, type: WorkbenchOperationType): Promise<void> {
    const pluginId = item.pluginId
    if (this.restart === undefined) {
      // No supervisor is reachable; the confirm dialog stays visible instead.
      this.patchOperationPhase(pluginId, type, 'restart-required')
      return
    }
    this.patchOperationPhase(pluginId, type, 'restarting-host')
    try {
      await this.restart.restartHost()
    } catch (error) {
      this.patchOperationPhase(pluginId, type, 'restart-required')
      this.patch({ message: messageOf(error) })
      return
    }
    if (!(await this.waitForHostRunning())) {
      this.patchOperationPhase(pluginId, type, 'restart-required')
      return
    }
    this.patchOperationPhase(pluginId, type, 'reconnecting')
    this.savePendingVerify({ pluginId, packageName: item.packageName, targetVersion: item.version, type, startedAt: Date.now() })
    this.restart.reloadPage()
  }

  private settlePendingVerify(
    pending: PendingVerify,
    installedStates: Readonly<Record<string, InstalledPluginState>>,
  ): Partial<WorkbenchCatalogState> {
    const installed = installedStates[pending.packageName]
    if (installed !== undefined && installed.version === pending.targetVersion) {
      this.clearPendingVerify()
      return {
        operationStates: { ...this.store.getSnapshot().operationStates, [pending.pluginId]: { type: pending.type, phase: 'applied' } },
      }
    }
    if (installed === undefined || Date.now() - pending.startedAt > PENDING_VERIFY_TIMEOUT_MS) {
      this.clearPendingVerify()
      return {
        operationStates: { ...this.store.getSnapshot().operationStates, [pending.pluginId]: { type: pending.type, phase: 'failed' } },
        message: installed === undefined
          ? 'The updated plugin is no longer installed'
          : 'The updated version did not finish loading',
      }
    }
    return {}
  }

  private readPendingVerify(): PendingVerify | undefined {
    if (this.storage === undefined) return undefined
    try {
      const raw = this.storage.getItem(PENDING_VERIFY_KEY)
      return raw === null ? undefined : JSON.parse(raw) as PendingVerify
    } catch {
      this.clearPendingVerify()
      return undefined
    }
  }

  private savePendingVerify(pending: PendingVerify): void {
    try {
      this.storage?.setItem(PENDING_VERIFY_KEY, JSON.stringify(pending))
    } catch {
      // Storage being unavailable keeps the flow working without verification.
    }
  }

  private clearPendingVerify(): void {
    try {
      this.storage?.removeItem(PENDING_VERIFY_KEY)
    } catch {
      // Nothing else to do when storage is unavailable.
    }
  }

  private async waitForHostRunning(timeoutMs = 90_000, pollMs = 500): Promise<boolean> {
    if (this.restart === undefined) return false
    const waitMs = this.restart.waitMs ?? (ms => new Promise<void>(resolve => setTimeout(resolve, ms)))
    for (let waited = 0; waited < timeoutMs; waited += pollMs) {
      await waitMs(pollMs)
      try {
        if ((await this.restart.hostStatus()).state === 'running') return true
      } catch {
        // The supervisor may itself be restarting; keep polling until the deadline.
      }
    }
    return false
  }

  /**
   * Runs the initial install. If the pnpm run failed leaving undecided scripts, records the
   * request parameters as a retry plan and surfaces a build-approval dialog instead of a
   * generic failure.
   */
  private async install(item: CatalogItem): Promise<void> {
    const requestId = randomUUID() as PluginInstallRequestId
    this.activeRequests.set(requestId, item.pluginId)
    this.startOperation(item.pluginId, 'install')
    this.patch({ logs: { ...this.store.getSnapshot().logs, [item.pluginId]: [] }, pendingApproval: undefined })
    try {
      const grant = await this.client.installGrant(item.pluginId, item.version)
      const result = await this.installBundle(`${grant.packageName}@${grant.version}`, {
        registry: grant.registryUrl,
        authToken: grant.token,
        saveExact: true,
        requestId,
      })
      if (this.checkPendingBuildsInstall(item.pluginId, requestId, 'install', result, {
        kind: 'install',
        spec: `${grant.packageName}@${grant.version}`,
        registry: grant.registryUrl,
        authToken: grant.token,
        saveExact: true,
      })) {
        return
      }
      this.settleCallResult(item.pluginId, 'install', result)
      await this.syncInstalledStates()
      if (result.ok && result.value.application === 'restart-required') {
        await this.applyPendingRestart(item, 'install')
      }
    } catch (error) {
      this.failOperation(item.pluginId, 'install', error)
    } finally {
      this.activeRequests.delete(requestId)
    }
  }

  /**
   * Runs the initial update. When pnpm scripts need approval the request is retried from
   * {@link approveBuilds}; this entry only records the retry plan and pending list.
   */
  private async update(item: CatalogItem): Promise<void> {
    const installed = this.store.getSnapshot().installedStates[item.packageName]
    if (installed === undefined) throw new Error('This plugin is not installed')
    const requestId = randomUUID() as PluginInstallRequestId
    this.activeRequests.set(requestId, item.pluginId)
    this.startOperation(item.pluginId, 'update')
    this.patch({ logs: { ...this.store.getSnapshot().logs, [item.pluginId]: [] }, pendingApproval: undefined })
    try {
      const [targetGrant, restoreGrant] = await Promise.all([
        this.client.installGrant(item.pluginId, item.version),
        this.client.installGrant(item.pluginId, installed.version),
      ])
      const answer = await this.updateBundle(item.packageName, item.version, {
        registry: targetGrant.registryUrl,
        authToken: targetGrant.token,
        restoreAuthToken: restoreGrant.token,
        requestId,
      })
      if (this.checkPendingBuildsUpdate(item.pluginId, requestId, answer, item.packageName, item.version, {
        registry: targetGrant.registryUrl,
        authToken: targetGrant.token,
        restoreAuthToken: restoreGrant.token,
      })) {
        return
      }
      if (!answer.ok || answer.value === undefined) {
        throw new Error(answer.error?.message ?? 'The plugin update failed')
      }
      const { result, restore } = answer.value
      const rolledBack = restore !== undefined
        && (restore.application === 'applied' || restore.application === 'restart-required')
      if ((result.application === 'failed' || result.application === 'cancelled') && rolledBack) {
        const reason = result.error?.diagnostic ?? result.error?.code ?? 'The plugin update failed'
        this.failOperation(item.pluginId, 'update', new Error(`${reason}; version ${installed.version} was restored`))
        return
      }
      this.settleChangeResult(item.pluginId, 'update', result)
      await this.syncInstalledStates()
      await this.select(item.pluginId)
      if (answer.value.result.application === 'restart-required') {
        await this.applyPendingRestart(item, 'update')
      }
    } catch (error) {
      this.failOperation(item.pluginId, 'update', error)
    } finally {
      this.activeRequests.delete(requestId)
    }
  }

  /**
   * Replays the stalled install or update with the exact scripts the user approved.
   * Preserves the original requestId so logs stay contiguous with the initial attempt.
   */
  private async approveBuilds(): Promise<void> {
    const pending = this.store.getSnapshot().pendingApproval
    if (pending === undefined) return
    this.activeRequests.set(pending.requestId, pending.pluginId)
    this.startOperation(pending.pluginId, pending.operationType)
    this.patch({ pendingApproval: undefined, message: undefined })
    try {
      switch (pending.retry.kind) {
        case 'install': {
          const { retry } = pending
          const options = {
            ...(retry.registry === undefined ? {} : { registry: retry.registry }),
            ...(retry.authToken === undefined ? {} : { authToken: retry.authToken }),
            ...(retry.saveExact === undefined ? {} : { saveExact: retry.saveExact }),
            requestId: pending.requestId,
            approvedBuilds: [...pending.pendingBuilds],
          }
          const result = await this.installBundle(retry.spec, options)
          if (result.ok && result.value.error?.code === 'stale-approval') {
            // The scripts were already decided; retry once without approval to refresh the pending list.
            await this.refreshPendingBuildsInstall(pending.pluginId, retry)
            return
          }
          this.settleCallResult(pending.pluginId, pending.operationType, result)
          await this.syncInstalledStates()
          if (result.ok && result.value.application === 'restart-required') {
            this.patchOperationPhase(pending.pluginId, pending.operationType, 'restart-required')
          }
          return
        }
        case 'update': {
          const { retry } = pending
          const options = {
            ...(retry.registry === undefined ? {} : { registry: retry.registry }),
            ...(retry.authToken === undefined ? {} : { authToken: retry.authToken }),
            ...(retry.restoreAuthToken === undefined ? {} : { restoreAuthToken: retry.restoreAuthToken }),
            requestId: pending.requestId,
            approvedBuilds: [...pending.pendingBuilds],
          }
          const answer = await this.updateBundle(retry.name, retry.version, options)
          if (answer.ok && answer.value?.result.error?.code === 'stale-approval') {
            await this.refreshPendingBuildsUpdate(pending.pluginId, retry)
            return
          }
          if (!answer.ok || answer.value === undefined) {
            throw new Error(answer.error?.message ?? 'The plugin update failed')
          }
          const installed = this.store.getSnapshot().installedStates[retry.name]
          const { result, restore } = answer.value
          const rolledBack = restore !== undefined
            && (restore.application === 'applied' || restore.application === 'restart-required')
          if ((result.application === 'failed' || result.application === 'cancelled') && rolledBack) {
            const reason = result.error?.diagnostic ?? result.error?.code ?? 'The plugin update failed'
            this.failOperation(pending.pluginId, pending.operationType, new Error(
              `${reason}; version ${installed?.version ?? 'the previous one'} was restored`,
            ))
            return
          }
          this.settleChangeResult(pending.pluginId, pending.operationType, result)
          await this.syncInstalledStates()
          if (answer.value.result.application === 'restart-required') {
            this.patchOperationPhase(pending.pluginId, pending.operationType, 'restart-required')
          }
          return
        }
      }
    } catch (error) {
      this.failOperation(pending.pluginId, pending.operationType, error)
    } finally {
      this.activeRequests.delete(pending.requestId)
    }
  }

  /** Abandons the pending build approval; the plugin stays in its failed state. */
  private async cancelBuilds(): Promise<void> {
    const pending = this.store.getSnapshot().pendingApproval
    if (pending === undefined) return
    this.patch({
      pendingApproval: undefined,
      operationStates: {
        ...this.store.getSnapshot().operationStates,
        [pending.pluginId]: { type: pending.operationType, phase: 'failed' },
      },
    })
    await Promise.resolve()
  }

  private async setEnabled(item: CatalogItem, enabled: boolean): Promise<void> {
    this.startOperation(item.pluginId, enabled ? 'enable' : 'disable')
    try {
      const answer = await this.setBundleEnabled(item.packageName, enabled)
      this.settleCallResult(item.pluginId, enabled ? 'enable' : 'disable', answer)
      await this.syncInstalledStates()
    } catch (error) {
      this.failOperation(item.pluginId, enabled ? 'enable' : 'disable', error)
    }
  }

  private async uninstall(item: CatalogItem): Promise<void> {
    this.startOperation(item.pluginId, 'uninstall')
    try {
      const answer = await this.removeBundle(item.packageName)
      this.settleCallResult(item.pluginId, 'uninstall', answer)
      await this.syncInstalledStates()
    } catch (error) {
      this.failOperation(item.pluginId, 'uninstall', error)
    }
  }

  private async readInstalledStates(): Promise<Readonly<Record<string, InstalledPluginState>>> {
    const answer = await this.listBundles()
    if (!answer.ok || answer.value === undefined) {
      throw new Error(answer.error?.message ?? 'Installed plugins could not be read')
    }
    const states: Record<string, InstalledPluginState> = {}
    for (const bundle of answer.value) {
      if (bundle.installed && bundle.version !== undefined) {
        states[bundle.name] = { version: bundle.version, enabled: bundle.enabled }
      }
    }
    return states
  }

  private async syncInstalledStates(): Promise<void> {
    try {
      this.patch({ installedStates: await this.readInstalledStates() })
    } catch {
      // The operation result remains visible even if the immediate bundle read fails.
    }
  }

  private startOperation(pluginId: string, type: WorkbenchOperationType): void {
    this.patch({
      operationStates: { ...this.store.getSnapshot().operationStates, [pluginId]: { type, phase: 'running' } },
      message: undefined,
    })
  }

  private patchOperationPhase(pluginId: string, type: WorkbenchOperationType, phase: WorkbenchOperationPhase): void {
    this.patch({
      operationStates: { ...this.store.getSnapshot().operationStates, [pluginId]: { type, phase } },
    })
  }

  private settleCallResult(
    pluginId: string,
    type: WorkbenchOperationType,
    result: RemoteChangeResult | InstallBundleResult,
  ): void {
    if (!result.ok) {
      this.failOperation(pluginId, type, new Error(result.error?.message ?? 'The plugin operation failed'))
      return
    }
    this.settleChangeResult(pluginId, type, result.value)
  }

  private settleChangeResult(
    pluginId: string,
    type: WorkbenchOperationType,
    result: { application?: 'applied' | 'restart-required' | 'failed' | 'cancelled' | 'overridden'; error?: { code?: string; diagnostic?: string } } | undefined,
  ): void {
    const application = result?.application
    if (application === 'failed' || application === 'cancelled') {
      this.failOperation(pluginId, type, new Error(result?.error?.diagnostic ?? result?.error?.code ?? 'The plugin operation failed'))
      return
    }
    this.patch({
      operationStates: {
        ...this.store.getSnapshot().operationStates,
        [pluginId]: { type, phase: application === 'restart-required' ? 'restart-required' : 'applied' },
      },
    })
  }

  private failOperation(pluginId: string, type: WorkbenchOperationType, error: unknown): void {
    this.patch({
      operationStates: {
        ...this.store.getSnapshot().operationStates,
        [pluginId]: { type, phase: 'failed' },
      },
      message: messageOf(error),
    })
  }

  /** True when the result carried scripts awaiting approval (state surfaced to the UI). */
  private checkPendingBuildsInstall(
    pluginId: string,
    requestId: PluginInstallRequestId,
    operationType: 'install' | 'update',
    result: InstallBundleResult,
    retry: BuildApprovalRetry,
  ): boolean {
    if (!result.ok) return false
    const pending = result.value.pendingBuilds
    if (pending === undefined || pending.length === 0) return false
    this.patch({
      operationStates: {
        ...this.store.getSnapshot().operationStates,
        [pluginId]: { type: operationType, phase: 'failed' },
      },
      pendingApproval: { pluginId, operationType, pendingBuilds: pending, requestId, retry },
    })
    return true
  }

  /** True when the update's inner result carried scripts awaiting approval (state surfaced to the UI). */
  private checkPendingBuildsUpdate(
    pluginId: string,
    requestId: PluginInstallRequestId,
    answer: RemoteUpdateResult,
    _name: string,
    _version: string,
    retryPartial: { registry?: string; authToken?: string; restoreAuthToken?: string },
  ): boolean {
    if (!answer.ok || answer.value === undefined) return false
    const pending = answer.value.result.pendingBuilds
    if (pending === undefined || pending.length === 0) return false
    this.patch({
      operationStates: {
        ...this.store.getSnapshot().operationStates,
        [pluginId]: { type: 'update', phase: 'failed' },
      },
      pendingApproval: {
        pluginId,
        operationType: 'update',
        pendingBuilds: pending,
        requestId,
        retry: { kind: 'update', name: _name, version: _version, ...retryPartial },
      },
    })
    return true
  }

  /** Re-fires the install with no approvedBuilds so the plugin manager refreshes its pending list. */
  private async refreshPendingBuildsInstall(pluginId: string, retry: BuildApprovalRetry): Promise<void> {
    if (retry.kind !== 'install') return
    const requestId = randomUUID() as PluginInstallRequestId
    this.activeRequests.set(requestId, pluginId)
    try {
      const options = {
        ...(retry.registry === undefined ? {} : { registry: retry.registry }),
        ...(retry.authToken === undefined ? {} : { authToken: retry.authToken }),
        ...(retry.saveExact === undefined ? {} : { saveExact: retry.saveExact }),
        requestId,
      }
      const result = await this.installBundle(retry.spec, options)
      if (this.checkPendingBuildsInstall(pluginId, requestId, 'install', result, retry)) {
        return
      }
      this.settleCallResult(pluginId, 'install', result)
      await this.syncInstalledStates()
    } catch (error) {
      this.failOperation(pluginId, 'install', error)
    } finally {
      this.activeRequests.delete(requestId)
    }
  }

  private async refreshPendingBuildsUpdate(pluginId: string, retry: BuildApprovalRetry): Promise<void> {
    if (retry.kind !== 'update') return
    const requestId = randomUUID() as PluginInstallRequestId
    this.activeRequests.set(requestId, pluginId)
    try {
      const options = {
        ...(retry.registry === undefined ? {} : { registry: retry.registry }),
        ...(retry.authToken === undefined ? {} : { authToken: retry.authToken }),
        ...(retry.restoreAuthToken === undefined ? {} : { restoreAuthToken: retry.restoreAuthToken }),
        requestId,
      }
      const answer = await this.updateBundle(retry.name, retry.version, options)
      const retryPartial = {
        ...(retry.registry === undefined ? {} : { registry: retry.registry }),
        ...(retry.authToken === undefined ? {} : { authToken: retry.authToken }),
        ...(retry.restoreAuthToken === undefined ? {} : { restoreAuthToken: retry.restoreAuthToken }),
      }
      if (this.checkPendingBuildsUpdate(pluginId, requestId, answer, retry.name, retry.version, retryPartial)) {
        return
      }
      if (!answer.ok || answer.value === undefined) {
        throw new Error(answer.error?.message ?? 'The plugin update failed')
      }
      this.settleChangeResult(pluginId, 'update', answer.value.result)
      await this.syncInstalledStates()
    } catch (error) {
      this.failOperation(pluginId, 'update', error)
    } finally {
      this.activeRequests.delete(requestId)
    }
  }

  private patch(next: Partial<WorkbenchCatalogState>): void {
    this.store.set({ ...this.store.getSnapshot(), ...next })
  }
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : 'The Workbench request failed'
}
