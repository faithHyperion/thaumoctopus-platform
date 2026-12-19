/** Client half: mounts the Platform Bridge Remote namespace for consumers. */
import type { Context } from '@deepseek-ai/cordis'
// Type-only: pulls the Remote Context merge (`ctx.remote.$mount`).
import type {} from '@deepseek-ai/dsh-api-remotes/client'
import platformBridgeRemote from '@thaumoctopus/platform-bridge/remote'

/** Required service: the typed Remote mount. */
export const inject = ['remote']

/**
 * Mount the Platform Bridge contribution so `ctx.remote.platformBridge` is
 * available to the rest of the Client assembly.
 * @param ctx - Client root context carrying the Remote service.
 */
export async function apply(ctx: Context): Promise<void> {
  await ctx.remote.$mount(platformBridgeRemote)
}
