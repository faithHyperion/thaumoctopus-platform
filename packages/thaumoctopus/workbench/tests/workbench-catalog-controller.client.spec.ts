/** The catalog controller reconciles Control Plane data with installed bundles. */
import { expect, it, vi } from 'vitest'
import type {
  CatalogItem, ControlPlaneClient, ControlPlaneUser, InstallGrant, PluginVersionInfo,
} from '../src/client/control-plane.ts'
import {
  WorkbenchCatalogController,
  type InstallBundleResult,
  type RemoteChangeResult,
  type RemoteUpdateResult,
  type WorkbenchRestartControls,
} from '../src/client/catalog-controller.ts'

const USER: ControlPlaneUser = {
  id: 1, email: 'admin@example.com', plan: 'enterprise', role: 'admin', status: 'active',
}

const ITEM: CatalogItem = {
  pluginId: 'legal',
  packageName: '@thaumoctopus/plugin-legal',
  displayName: 'Legal assistant',
  description: 'Contract review.',
  icon: '',
  version: '1.2.0',
  channel: 'stable',
  minDsh: '>=0.2.2-alpha.2 <0.3.0',
  categories: ['legal'],
  plans: ['enterprise'],
  state: 'available',
  releaseNotes: '',
}

function grant(version: string): InstallGrant {
  return {
    pluginId: 'legal',
    packageName: '@thaumoctopus/plugin-legal',
    version,
    registryUrl: 'http://localhost:18080/registry/',
    token: `grant-token-${version}`,
    expiresAt: new Date(Date.now() + 600000).toISOString(),
    expiresIn: 600,
  }
}

function restartControls(): WorkbenchRestartControls & {
  restartHost: ReturnType<typeof vi.fn<() => Promise<void>>>
  hostStatus: ReturnType<typeof vi.fn<() => Promise<{ state: 'running' }>>>
  reloadPage: ReturnType<typeof vi.fn<() => void>>
  waitMs: ReturnType<typeof vi.fn<(ms: number) => Promise<void>>>
} {
  return {
    restartHost: vi.fn(async () => {}),
    hostStatus: vi.fn(async () => ({ state: 'running' as const })),
    reloadPage: vi.fn(),
    waitMs: vi.fn(async () => {}),
  }
}

function memoryStorage(): Pick<Storage, 'getItem' | 'removeItem' | 'setItem'> {
  const entries = new Map<string, string>()
  return {
    getItem: key => entries.get(key) ?? null,
    removeItem: (key) => { entries.delete(key) },
    setItem: (key, value) => { entries.set(key, value) },
  }
}

it('remembers installed versions after refresh and updates with two scoped grants', async () => {
  const installGrant = vi.fn(async (_pluginId: string, version: string) => grant(version))
  const client = {
    hasSession: () => true,
    currentUser: () => USER,
    catalog: vi.fn(async () => [ITEM]),
    pluginVersions: vi.fn(async (): Promise<readonly PluginVersionInfo[]> => [{
      version: '1.2.0', channel: 'stable', releaseNotes: 'Installed', minDsh: '>=0.2.2-alpha.2', size: 316, createdAt: '2026-11-06T02:45:07Z',
    }]),
    installGrant,
  } as unknown as ControlPlaneClient
  let installedVersion = '1.1.0'
  const listBundles = vi.fn(async () => ({
    ok: true,
    value: [{ name: ITEM.packageName, installed: true, version: installedVersion, enabled: true }],
  }))
  const updateBundle = vi.fn(async (): Promise<RemoteUpdateResult> => ({
    ok: true,
    value: { from: '1.1.0', to: '1.2.0', result: { application: 'applied' } },
  }))
  const setBundleEnabled = vi.fn(async (): Promise<RemoteChangeResult> => ({ ok: true, value: { application: 'applied' } }))
  const removeBundle = vi.fn(async (): Promise<RemoteChangeResult> => ({ ok: true, value: { application: 'applied' } }))
  const controller = new WorkbenchCatalogController(
    client,
    vi.fn(async (): Promise<InstallBundleResult> => ({ ok: true, value: { application: 'applied' } })),
    listBundles,
    updateBundle,
    setBundleEnabled,
    removeBundle,
    restartControls(),
  )
  const face = controller.face()

  await face.refresh()
  expect(face.hooks.catalog.getSnapshot().installedStates).toEqual({
    '@thaumoctopus/plugin-legal': { version: '1.1.0', enabled: true },
  })

  installedVersion = '1.2.0'
  await face.update(ITEM)
  await vi.waitFor(() => {
    expect(face.hooks.catalog.getSnapshot().installedStates[ITEM.packageName]?.version).toBe('1.2.0')
  })
  expect(installGrant.mock.calls[0]).toEqual(['legal', '1.2.0'])
  expect(installGrant.mock.calls[1]).toEqual(['legal', '1.1.0'])
  expect(updateBundle).toHaveBeenCalledWith('@thaumoctopus/plugin-legal', '1.2.0', {
    registry: 'http://localhost:18080/registry/',
    authToken: 'grant-token-1.2.0',
    restoreAuthToken: 'grant-token-1.1.0',
    requestId: expect.any(String) as string,
  })
})

it('applies a restart-required update through the supervisor and reloads the page', async () => {
  const client = {
    hasSession: () => true,
    currentUser: () => USER,
    catalog: vi.fn(async () => [ITEM]),
    pluginVersions: vi.fn(async (): Promise<readonly PluginVersionInfo[]> => []),
    installGrant: vi.fn(async (_pluginId: string, version: string) => grant(version)),
  } as unknown as ControlPlaneClient
  const listBundles = vi.fn(async () => ({
    ok: true,
    value: [{ name: ITEM.packageName, installed: true, version: '1.2.0', enabled: true }],
  }))
  const updateBundle = vi.fn(async (): Promise<RemoteUpdateResult> => ({
    ok: true,
    value: { from: '1.1.0', to: '1.2.0', result: { application: 'restart-required' } },
  }))
  let polls = 0
  const controls: WorkbenchRestartControls = {
    restartHost: vi.fn(async () => {}),
    hostStatus: vi.fn(async () => {
      polls += 1
      return { state: polls >= 2 ? ('running' as const) : ('starting' as const) }
    }),
    reloadPage: vi.fn(),
    waitMs: vi.fn(async () => {}),
  }
  const controller = new WorkbenchCatalogController(
    client,
    vi.fn(async (): Promise<InstallBundleResult> => ({ ok: true, value: { application: 'applied' } })),
    listBundles,
    updateBundle,
    vi.fn(async (): Promise<RemoteChangeResult> => ({ ok: true, value: { application: 'applied' } })),
    vi.fn(async (): Promise<RemoteChangeResult> => ({ ok: true, value: { application: 'applied' } })),
    controls,
  )
  const face = controller.face()

  await face.refresh()
  await face.update(ITEM)

  expect(controls.restartHost).toHaveBeenCalledTimes(1)
  expect(controls.reloadPage).toHaveBeenCalledTimes(1)
  const snapshot = face.hooks.catalog.getSnapshot()
  expect(snapshot.operationStates[ITEM.pluginId]).toEqual({ type: 'update', phase: 'reconnecting' })
  expect(snapshot.message).toBeUndefined()
})

it('keeps the confirm dialog state when the automatic restart fails and retries on confirm', async () => {
  const client = {
    hasSession: () => true,
    currentUser: () => USER,
    catalog: vi.fn(async () => [ITEM]),
    pluginVersions: vi.fn(async (): Promise<readonly PluginVersionInfo[]> => []),
    installGrant: vi.fn(async (_pluginId: string, version: string) => grant(version)),
  } as unknown as ControlPlaneClient
  const listBundles = vi.fn(async () => ({
    ok: true,
    value: [{ name: ITEM.packageName, installed: true, version: '1.2.0', enabled: true }],
  }))
  const updateBundle = vi.fn(async (): Promise<RemoteUpdateResult> => ({
    ok: true,
    value: { from: '1.1.0', to: '1.2.0', result: { application: 'restart-required' } },
  }))
  const restartHost = vi.fn<() => Promise<void>>()
    .mockRejectedValueOnce(new Error('The supervisor is offline'))
    .mockResolvedValueOnce(undefined)
  const controls: WorkbenchRestartControls = {
    restartHost,
    hostStatus: vi.fn(async () => ({ state: 'running' as const })),
    reloadPage: vi.fn(),
    waitMs: vi.fn(async () => {}),
  }
  const controller = new WorkbenchCatalogController(
    client,
    vi.fn(async (): Promise<InstallBundleResult> => ({ ok: true, value: { application: 'applied' } })),
    listBundles,
    updateBundle,
    vi.fn(async (): Promise<RemoteChangeResult> => ({ ok: true, value: { application: 'applied' } })),
    vi.fn(async (): Promise<RemoteChangeResult> => ({ ok: true, value: { application: 'applied' } })),
    controls,
  )
  const face = controller.face()

  await face.refresh()
  await face.update(ITEM)

  let snapshot = face.hooks.catalog.getSnapshot()
  expect(snapshot.operationStates[ITEM.pluginId]).toEqual({ type: 'update', phase: 'restart-required' })
  expect(snapshot.message).toBe('The supervisor is offline')
  expect(controls.reloadPage).not.toHaveBeenCalled()

  await face.confirmRestart(ITEM)

  expect(restartHost).toHaveBeenCalledTimes(2)
  expect(controls.reloadPage).toHaveBeenCalledTimes(1)
  snapshot = face.hooks.catalog.getSnapshot()
  expect(snapshot.operationStates[ITEM.pluginId]).toEqual({ type: 'update', phase: 'reconnecting' })
})

it('restores verification state after a reload and marks the update applied once the target version is live', async () => {
  const client = {
    hasSession: () => true,
    currentUser: () => USER,
    catalog: vi.fn(async () => [ITEM]),
    installGrant: vi.fn(async (_pluginId: string, version: string) => grant(version)),
  } as unknown as ControlPlaneClient
  const listBundles = vi.fn(async () => ({
    ok: true,
    value: [{ name: ITEM.packageName, installed: true, version: '1.2.0', enabled: true }],
  }))
  const updateBundle = vi.fn(async (): Promise<RemoteUpdateResult> => ({
    ok: true,
    value: { from: '1.1.0', to: '1.2.0', result: { application: 'restart-required' } },
  }))
  const storage = memoryStorage()
  const controls = restartControls()
  const controller = new WorkbenchCatalogController(
    client,
    vi.fn(async (): Promise<InstallBundleResult> => ({ ok: true, value: { application: 'applied' } })),
    listBundles,
    updateBundle,
    vi.fn(async (): Promise<RemoteChangeResult> => ({ ok: true, value: { application: 'applied' } })),
    vi.fn(async (): Promise<RemoteChangeResult> => ({ ok: true, value: { application: 'applied' } })),
    controls,
    storage,
  )
  const face = controller.face()

  await face.refresh()
  await face.update(ITEM)

  expect(controls.reloadPage).toHaveBeenCalledTimes(1)
  const pending = JSON.parse(storage.getItem('thaumoctopus.workbench.pendingVerify')!) as {
    packageName: string
    targetVersion: string
  }
  expect(pending.packageName).toBe(ITEM.packageName)
  expect(pending.targetVersion).toBe('1.2.0')

  const remounted = new WorkbenchCatalogController(
    client,
    vi.fn(async (): Promise<InstallBundleResult> => ({ ok: true, value: { application: 'applied' } })),
    listBundles,
    updateBundle,
    vi.fn(async (): Promise<RemoteChangeResult> => ({ ok: true, value: { application: 'applied' } })),
    vi.fn(async (): Promise<RemoteChangeResult> => ({ ok: true, value: { application: 'applied' } })),
    restartControls(),
    storage,
  )
  const secondFace = remounted.face()
  expect(secondFace.hooks.catalog.getSnapshot().operationStates[ITEM.pluginId]).toEqual({ type: 'update', phase: 'verifying' })

  await secondFace.refresh()

  const snapshot = secondFace.hooks.catalog.getSnapshot()
  expect(snapshot.operationStates[ITEM.pluginId]).toEqual({ type: 'update', phase: 'applied' })
  expect(snapshot.message).toBeUndefined()
  expect(storage.getItem('thaumoctopus.workbench.pendingVerify')).toBeNull()
})

it('marks the update failed when the target version does not load before the deadline', async () => {
  const client = {
    hasSession: () => true,
    currentUser: () => USER,
    catalog: vi.fn(async () => [ITEM]),
  } as unknown as ControlPlaneClient
  const listBundles = vi.fn(async () => ({
    ok: true,
    value: [{ name: ITEM.packageName, installed: true, version: '1.1.0', enabled: true }],
  }))
  const storage = memoryStorage()
  storage.setItem('thaumoctopus.workbench.pendingVerify', JSON.stringify({
    pluginId: ITEM.pluginId,
    packageName: ITEM.packageName,
    targetVersion: '1.2.0',
    type: 'update',
    startedAt: Date.now() - 200_000,
  }))
  const controller = new WorkbenchCatalogController(
    client,
    vi.fn(async (): Promise<InstallBundleResult> => ({ ok: true, value: { application: 'applied' } })),
    listBundles,
    vi.fn(async (): Promise<RemoteUpdateResult> => ({ ok: false, error: {} })),
    vi.fn(async (): Promise<RemoteChangeResult> => ({ ok: true, value: { application: 'applied' } })),
    vi.fn(async (): Promise<RemoteChangeResult> => ({ ok: true, value: { application: 'applied' } })),
    restartControls(),
    storage,
  )
  const face = controller.face()
  expect(face.hooks.catalog.getSnapshot().operationStates[ITEM.pluginId]).toEqual({ type: 'update', phase: 'verifying' })

  await face.refresh()

  const snapshot = face.hooks.catalog.getSnapshot()
  expect(snapshot.operationStates[ITEM.pluginId]).toEqual({ type: 'update', phase: 'failed' })
  expect(snapshot.message).toBe('The updated version did not finish loading')
  expect(storage.getItem('thaumoctopus.workbench.pendingVerify')).toBeNull()
})

it('reports the restored version when an update fails but rolls back cleanly', async () => {
  const client = {
    hasSession: () => true,
    currentUser: () => USER,
    catalog: vi.fn(async () => [ITEM]),
    installGrant: vi.fn(async (_pluginId: string, version: string) => grant(version)),
  } as unknown as ControlPlaneClient
  const listBundles = vi.fn(async () => ({
    ok: true,
    value: [{ name: ITEM.packageName, installed: true, version: '1.1.0', enabled: true }],
  }))
  const updateBundle = vi.fn(async (): Promise<RemoteUpdateResult> => ({
    ok: true,
    value: {
      from: '1.1.0',
      to: '1.2.0',
      result: { application: 'failed', error: { code: 'install_failed' } },
      restore: { application: 'applied' },
    },
  }))
  const controller = new WorkbenchCatalogController(
    client,
    vi.fn(async (): Promise<InstallBundleResult> => ({ ok: true, value: { application: 'applied' } })),
    listBundles,
    updateBundle,
    vi.fn(async (): Promise<RemoteChangeResult> => ({ ok: true, value: { application: 'applied' } })),
    vi.fn(async (): Promise<RemoteChangeResult> => ({ ok: true, value: { application: 'applied' } })),
    restartControls(),
  )
  const face = controller.face()

  await face.refresh()
  await face.update(ITEM)

  const snapshot = face.hooks.catalog.getSnapshot()
  expect(snapshot.operationStates[ITEM.pluginId]).toEqual({ type: 'update', phase: 'failed' })
  expect(snapshot.message).toContain('install_failed')
  expect(snapshot.message).toContain('version 1.1.0 was restored')
})

/** The pnpm scripts the plugin manager blocks before installation. */
const BUILDS = ['@esbuild/linux-x64@0.21.5', '@swc/core-linux-x64-gnu@1.9.3']

function buildBlockedInstall(): InstallBundleResult {
  return {
    ok: true,
    value: {
      application: 'failed',
      error: { code: 'operation-error', diagnostic: 'pnpm blocked install scripts' },
      pendingBuilds: BUILDS,
    },
  }
}

it('install failing with pendingBuilds enters build-approval instead of a generic failure', async () => {
  const client = {
    hasSession: () => true,
    currentUser: () => USER,
    catalog: vi.fn(async () => [ITEM]),
    installGrant: vi.fn(async (_pluginId: string, version: string) => grant(version)),
  } as unknown as ControlPlaneClient
  const listBundles = vi.fn(async () => ({
    ok: true,
    value: [] as readonly { readonly name: string; readonly installed: boolean; readonly version?: string; readonly enabled: boolean }[],
  }))
  const installBundle = vi.fn(async () => buildBlockedInstall())
  const controller = new WorkbenchCatalogController(
    client,
    installBundle,
    listBundles,
    vi.fn(async (): Promise<RemoteUpdateResult> => ({ ok: true, value: { from: '1.1.0', to: '1.2.0', result: { application: 'applied' } } })),
    vi.fn(async (): Promise<RemoteChangeResult> => ({ ok: true, value: { application: 'applied' } })),
    vi.fn(async (): Promise<RemoteChangeResult> => ({ ok: true, value: { application: 'applied' } })),
  )
  const face = controller.face()

  await face.refresh()
  await face.install(ITEM)

  const snapshot = face.hooks.catalog.getSnapshot()
  expect(snapshot.pendingApproval).toEqual({
    pluginId: ITEM.pluginId,
    operationType: 'install',
    pendingBuilds: BUILDS,
    requestId: expect.any(String) as string,
    retry: {
      kind: 'install',
      spec: `${grant(ITEM.version).packageName}@${grant(ITEM.version).version}`,
      registry: grant(ITEM.version).registryUrl,
      authToken: grant(ITEM.version).token,
      saveExact: true,
    },
  })
  expect(snapshot.message).toBeUndefined()
  expect(snapshot.operationStates[ITEM.pluginId]).toEqual({ type: 'install', phase: 'failed' })
  expect(installBundle).toHaveBeenCalledTimes(1)
})

it('approveBuilds replays the install with approvedBuilds and the same requestId', async () => {
  const client = {
    hasSession: () => true,
    currentUser: () => USER,
    catalog: vi.fn(async () => [ITEM]),
    installGrant: vi.fn(async (_pluginId: string, version: string) => grant(version)),
  } as unknown as ControlPlaneClient
  const listBundles = vi.fn(async () => ({
    ok: true,
    value: [] as readonly { readonly name: string; readonly installed: boolean; readonly version?: string; readonly enabled: boolean }[],
  }))
  const successAfterApproval: InstallBundleResult = { ok: true, value: { application: 'applied' } }
  const installBundle = vi
    .fn(async () => buildBlockedInstall())
    .mockResolvedValueOnce(buildBlockedInstall())
    .mockResolvedValueOnce(successAfterApproval)
  const controller = new WorkbenchCatalogController(
    client,
    installBundle,
    listBundles,
    vi.fn(async (): Promise<RemoteUpdateResult> => ({ ok: true, value: { from: '1.1.0', to: '1.2.0', result: { application: 'applied' } } })),
    vi.fn(async (): Promise<RemoteChangeResult> => ({ ok: true, value: { application: 'applied' } })),
    vi.fn(async (): Promise<RemoteChangeResult> => ({ ok: true, value: { application: 'applied' } })),
  )
  const face = controller.face()

  await face.refresh()
  await face.install(ITEM)

  const firstRequestId = face.hooks.catalog.getSnapshot().pendingApproval?.requestId
  expect(firstRequestId).toBeDefined()

  await face.approveBuilds()

  expect(installBundle).toHaveBeenCalledTimes(2)
  const calls = installBundle.mock.calls as unknown as [
    string,
    { approvedBuilds?: string[]; requestId?: unknown; registry?: string; authToken?: string; saveExact?: boolean },
  ][]
  const secondCall = calls[1]!
  expect(secondCall[0]).toBe(`${grant(ITEM.version).packageName}@${grant(ITEM.version).version}`)
  expect(secondCall[1].approvedBuilds).toEqual(BUILDS)
  expect(secondCall[1].requestId).toBe(firstRequestId)
  expect(secondCall[1].registry).toBe(grant(ITEM.version).registryUrl)
  expect(secondCall[1].authToken).toBe(grant(ITEM.version).token)
  expect(secondCall[1].saveExact).toBe(true)

  const after = face.hooks.catalog.getSnapshot()
  expect(after.pendingApproval).toBeUndefined()
  expect(after.operationStates[ITEM.pluginId]).toEqual({ type: 'install', phase: 'applied' })
})

it('cancelBuilds dismisses the approval and does not call install again', async () => {
  const client = {
    hasSession: () => true,
    currentUser: () => USER,
    catalog: vi.fn(async () => [ITEM]),
    installGrant: vi.fn(async (_pluginId: string, version: string) => grant(version)),
  } as unknown as ControlPlaneClient
  const listBundles = vi.fn(async () => ({
    ok: true,
    value: [] as readonly { readonly name: string; readonly installed: boolean; readonly version?: string; readonly enabled: boolean }[],
  }))
  const installBundle = vi.fn(async () => buildBlockedInstall())
  const controller = new WorkbenchCatalogController(
    client,
    installBundle,
    listBundles,
    vi.fn(async (): Promise<RemoteUpdateResult> => ({ ok: true, value: { from: '1.1.0', to: '1.2.0', result: { application: 'applied' } } })),
    vi.fn(async (): Promise<RemoteChangeResult> => ({ ok: true, value: { application: 'applied' } })),
    vi.fn(async (): Promise<RemoteChangeResult> => ({ ok: true, value: { application: 'applied' } })),
  )
  const face = controller.face()

  await face.refresh()
  await face.install(ITEM)
  expect(installBundle).toHaveBeenCalledTimes(1)

  await face.cancelBuilds()

  expect(installBundle).toHaveBeenCalledTimes(1)
  const snapshot = face.hooks.catalog.getSnapshot()
  expect(snapshot.pendingApproval).toBeUndefined()
  expect(snapshot.operationStates[ITEM.pluginId]).toEqual({ type: 'install', phase: 'failed' })
})

it('update retry keeps restoreAuthToken when approving blocked pnpm scripts', async () => {
  const installedVersion = '1.1.0'
  const client = {
    hasSession: () => true,
    currentUser: () => USER,
    catalog: vi.fn(async () => [ITEM]),
    installGrant: vi.fn(async (_pluginId: string, version: string) => grant(version)),
  } as unknown as ControlPlaneClient
  const listBundles = vi.fn(async () => ({
    ok: true,
    value: [{ name: ITEM.packageName, installed: true, version: installedVersion, enabled: true }],
  }))
  const blockedUpdate: RemoteUpdateResult = {
    ok: true,
    value: {
      from: installedVersion,
      to: ITEM.version,
      result: {
        application: 'failed',
        error: { code: 'operation-error', diagnostic: 'pnpm blocked install scripts' },
        pendingBuilds: BUILDS,
      },
    },
  }
  const successUpdate: RemoteUpdateResult = {
    ok: true,
    value: { from: installedVersion, to: ITEM.version, result: { application: 'applied' } },
  }
  const updateBundle = vi
    .fn(async () => blockedUpdate)
    .mockResolvedValueOnce(blockedUpdate)
    .mockResolvedValueOnce(successUpdate)
  const controller = new WorkbenchCatalogController(
    client,
    vi.fn(async (): Promise<InstallBundleResult> => ({ ok: true, value: { application: 'applied' } })),
    listBundles,
    updateBundle,
    vi.fn(async (): Promise<RemoteChangeResult> => ({ ok: true, value: { application: 'applied' } })),
    vi.fn(async (): Promise<RemoteChangeResult> => ({ ok: true, value: { application: 'applied' } })),
  )
  const face = controller.face()

  await face.refresh()
  await face.update(ITEM)

  const firstRequestId = face.hooks.catalog.getSnapshot().pendingApproval?.requestId
  expect(firstRequestId).toBeDefined()
  expect(updateBundle).toHaveBeenCalledTimes(1)

  await face.approveBuilds()

  expect(updateBundle).toHaveBeenCalledTimes(2)
  const calls = updateBundle.mock.calls as unknown as [
    string,
    string,
    { approvedBuilds?: string[]; requestId?: unknown; registry?: string; authToken?: string; restoreAuthToken?: string },
  ][]
  const secondCall = calls[1]!
  expect(secondCall[0]).toBe(ITEM.packageName)
  expect(secondCall[1]).toBe(ITEM.version)
  expect(secondCall[2].approvedBuilds).toEqual(BUILDS)
  expect(secondCall[2].requestId).toBe(firstRequestId)
  expect(secondCall[2].registry).toBe(grant(ITEM.version).registryUrl)
  expect(secondCall[2].authToken).toBe(grant(ITEM.version).token)
  expect(secondCall[2].restoreAuthToken).toBe(grant(installedVersion).token)

  const after = face.hooks.catalog.getSnapshot()
  expect(after.pendingApproval).toBeUndefined()
  expect(after.operationStates[ITEM.pluginId]).toEqual({ type: 'update', phase: 'applied' })
})

it('an ordinary install failure with no pendingBuilds skips the approval flow', async () => {
  const client = {
    hasSession: () => true,
    currentUser: () => USER,
    catalog: vi.fn(async () => [ITEM]),
    installGrant: vi.fn(async (_pluginId: string, version: string) => grant(version)),
  } as unknown as ControlPlaneClient
  const listBundles = vi.fn(async () => ({
    ok: true,
    value: [] as readonly { readonly name: string; readonly installed: boolean; readonly version?: string; readonly enabled: boolean }[],
  }))
  const plainFailure: InstallBundleResult = {
    ok: true,
    value: { application: 'failed', error: { code: 'registry-error', diagnostic: 'Registry unreachable' } },
  }
  const installBundle = vi.fn(async () => plainFailure)
  const controller = new WorkbenchCatalogController(
    client,
    installBundle,
    listBundles,
    vi.fn(async (): Promise<RemoteUpdateResult> => ({ ok: true, value: { from: '1.1.0', to: '1.2.0', result: { application: 'applied' } } })),
    vi.fn(async (): Promise<RemoteChangeResult> => ({ ok: true, value: { application: 'applied' } })),
    vi.fn(async (): Promise<RemoteChangeResult> => ({ ok: true, value: { application: 'applied' } })),
  )
  const face = controller.face()

  await face.refresh()
  await face.install(ITEM)

  const snapshot = face.hooks.catalog.getSnapshot()
  expect(snapshot.pendingApproval).toBeUndefined()
  expect(snapshot.message).toContain('Registry unreachable')
  expect(snapshot.operationStates[ITEM.pluginId]).toEqual({ type: 'install', phase: 'failed' })
})
