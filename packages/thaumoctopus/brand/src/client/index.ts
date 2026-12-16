/** Thaumoctopus occupants for the generic browser-brand slots and the sidebar launcher. */
import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client'
import { ThaumoctopusBrandName, ThaumoctopusHeroMark, ThaumoctopusMark } from './Brand.tsx'
import { HeroOctopus } from './HeroOctopus.tsx'
import { Launcher } from './Launcher.tsx'
import { en, zh } from './locales.ts'

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    /** Sidebar launcher copy. */
    'thaumoctopus.launcher': keyof typeof en
  }
}

/** Required services: the UI slot registry, the locale catalog, and `theme`, which owns the `useTheme` prop. */
export const inject = ['slots', 'locale', 'theme']

/**
 * Fill the sidebar brand slots as one declaration-aware registration set,
 * occupy the conversation hero's brand mark and frame layer, and own the
 * sidebar launcher that the disabled official account plugin used to fill.
 * @param ctx - Client root context.
 */
export function apply(ctx: ClientContext): void {
  ctx.effect(() => ctx.locale.register('thaumoctopus.launcher', { en, zh }), 'launcher: dictionaries')
  ctx.slots.inject('sidebar.brand.mark', () =>
    ctx.slots.inject('sidebar.brand.name', function* () {
      yield ctx.slots.register({ name: 'sidebar.brand.mark' }, ThaumoctopusMark)
      yield ctx.slots.register({ name: 'sidebar.brand.name' }, ThaumoctopusBrandName)
    }))
  ctx.slots.inject('conversation.hero.brand.mark', () =>
    ctx.slots.register({ name: 'conversation.hero.brand.mark' }, ThaumoctopusHeroMark))
  ctx.slots.inject('conversation.hero.frame', () => ctx.slots.register({
    name: 'conversation.hero.frame', id: 'thaumoctopus-hero-octopus',
  }, HeroOctopus))
  ctx.slots.inject('settings.launcher', () => ctx.slots.register({
    name: 'settings.launcher', locale: 'thaumoctopus.launcher',
  }, Launcher))
}
