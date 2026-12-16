/**
 * Thaumoctopus brand plugin, node half: publishes launcher options before
 * browser plugins activate, while the browser half ships through
 * `exports["./client"]`.
 */
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-host-webserver'
import {
  LAUNCHER_OPTIONS_GLOBAL, type LauncherOptions, LauncherOptionsSchema,
} from './launcher-config.ts'

/** Launcher options accepted from the profile patch. */
export interface Config extends LauncherOptions {}

/** Validated launcher options. */
export const Config = LauncherOptionsSchema

/**
 * Publish launcher options into the page initialization table.
 * @param ctx - Host context collecting page initialization data.
 * @param config - validated launcher options.
 */
export function apply(ctx: Context, config: Config): void {
  ctx.on('webserver/index-inject', (table) => {
    table.push({
      kind: 'global',
      name: LAUNCHER_OPTIONS_GLOBAL,
      value: { feedbackUrl: config.feedbackUrl } satisfies LauncherOptions,
    })
  })
}
