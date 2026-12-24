/** The Platform Bridge keeps the Control Plane session in credentials and forwards requests. */
import { afterEach, expect, it, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { LocalCredentialProvider } from '@deepseek-ai/dsh-credentials-local'
import { credentialKey } from '@deepseek-ai/dsh-credentials'
import { PlatformBridge } from '../src/index.ts'

const USER = { id: 1, email: 'admin@example.com', plan: 'enterprise', role: 'admin', status: 'active' }
const SESSION = { accessToken: 'access-1', refreshToken: 'refresh-1', user: USER }
const SESSION_KEY = credentialKey('thaumoctopus-platform-bridge', 'default')

interface Captured {
  url: string
  authorization: string | undefined
  body: Record<string, unknown> | undefined
}

const cleanups: Array<() => Promise<void>> = []
afterEach(async () => {
  vi.unstubAllGlobals()
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup()
})

async function fixture(responder: (captured: Captured) => Response) {
  const home = await mkdtemp(join(tmpdir(), 'dsh-platform-bridge-'))
  cleanups.push(() => rm(home, { recursive: true, force: true }))
  const ctx = new Context()
  const credentials = ctx.plugin(LocalCredentialProvider, { path: join(home, 'credentials.yaml'), watch: false })
  await credentials
  const requests: Captured[] = []
  const fetchMock = vi.fn(async (input: string | URL | Request, init: RequestInit = {}) => {
    const headers = new Headers(init.headers)
    const captured: Captured = {
      url: String(input instanceof Request ? input.url : input),
      authorization: headers.get('Authorization') ?? undefined,
      body: typeof init.body === 'string' ? JSON.parse(init.body) as Record<string, unknown> : undefined,
    }
    requests.push(captured)
    return responder(captured)
  })
  vi.stubGlobal('fetch', fetchMock)
  const provider = ctx.plugin(PlatformBridge, { controlPlaneUrl: 'http://control.test/' })
  await provider
  cleanups.push(async () => { await provider.dispose(); await credentials.dispose() })
  return { ctx, requests, bridge: ctx.platformBridge }
}

const json = (value: unknown, status = 200) => Response.json(value, { status })

it('reports anonymous state before login', async () => {
  const { bridge } = await fixture(() => json({}))
  expect(await bridge.getState()).toEqual({ user: null })
})

it('login persists the session and signs later requests with the bearer token', async () => {
  const { ctx, bridge, requests } = await fixture((captured) => {
    if (captured.url.endsWith('/v1/auth/login')) return json(SESSION)
    if (captured.url.endsWith('/v1/workbench/catalog')) return json({ items: [] })
    return json({})
  })

  expect(await bridge.login('admin@example.com', 'secret')).toEqual(USER)
  expect(requests[0]).toMatchObject({ url: 'http://control.test/v1/auth/login', body: { email: 'admin@example.com', password: 'secret' } })
  expect(await ctx.credentials.readRecord(SESSION_KEY)).toMatchObject({ kind: 'grant', payload: SESSION })
  expect(await bridge.getState()).toEqual({ user: USER })

  await bridge.catalog()
  expect(requests.at(-1)?.url).toBe('http://control.test/v1/workbench/catalog')
  expect(requests.at(-1)?.authorization).toBe('Bearer access-1')
})

it('logout ends the server session and drops the stored record', async () => {
  const { ctx, bridge, requests } = await fixture((captured) => {
    if (captured.url.endsWith('/v1/auth/login')) return json(SESSION)
    return json({})
  })

  await bridge.login('admin@example.com', 'secret')
  await bridge.logout()
  expect(requests.at(-1)).toMatchObject({ url: 'http://control.test/v1/auth/logout', body: { refreshToken: 'refresh-1' } })
  expect(await ctx.credentials.readRecord(SESSION_KEY)).toBeUndefined()
  expect(await bridge.getState()).toEqual({ user: null })
})

it('refreshes once and retries when a forwarded request meets a 401', async () => {
  const rotated = { accessToken: 'access-2', refreshToken: 'refresh-2', user: USER }
  let catalogCalls = 0
  const { bridge, requests } = await fixture((captured) => {
    if (captured.url.endsWith('/v1/auth/login')) return json(SESSION)
    if (captured.url.endsWith('/v1/auth/refresh')) return json(rotated)
    if (captured.url.endsWith('/v1/workbench/catalog')) {
      catalogCalls += 1
      return catalogCalls === 1 ? json({ error: { message: 'expired' } }, 401) : json({ items: [{ pluginId: 'legal' }] })
    }
    return json({})
  })

  await bridge.login('admin@example.com', 'secret')
  const items = await bridge.catalog()
  expect(items).toEqual([{ pluginId: 'legal' }])
  expect(catalogCalls).toBe(2)
  expect(requests.map(request => request.url.replace('http://control.test', ''))).toEqual([
    '/v1/auth/login', '/v1/workbench/catalog', '/v1/auth/refresh', '/v1/workbench/catalog',
  ])
  expect(requests[3]?.authorization).toBe('Bearer access-2')
})

it('surfaces the Control Plane error message when a request fails', async () => {
  const { bridge } = await fixture((captured) => {
    if (captured.url.endsWith('/v1/auth/login')) return json(SESSION)
    return json({ error: { message: 'Catalog unavailable' } }, 503)
  })

  await bridge.login('admin@example.com', 'secret')
  await expect(bridge.catalog()).rejects.toThrow('Catalog unavailable')
})
