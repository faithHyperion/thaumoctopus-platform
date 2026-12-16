/** Sidebar launcher: settings and feedback, with account entries arriving later. */
import { useCallback, useRef, useState } from 'react'
import {
  IconEllipsisOutlineMedium, IconPaperPlaneOutlineRegular, IconSettingsOutlineRegular, Menu,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import {
  LAUNCHER_OPTIONS_GLOBAL, type LauncherOptions, LauncherOptionsSchema,
} from '../launcher-config.ts'
import css from './Launcher.module.css'

/** Launcher props: sidebar geometry plus this package's copy. */
export type LauncherProps = PropsRuntime<'settings.launcher'> & PropsLocale<'thaumoctopus.launcher'>

/**
 * Read the deployment's launcher options from the page bootstrap.
 * @returns the validated options, falling back to schema defaults when the Host sent none.
 */
function readOptions(): LauncherOptions {
  const page = globalThis as Partial<Record<typeof LAUNCHER_OPTIONS_GLOBAL, unknown>>
  return LauncherOptionsSchema(page[LAUNCHER_OPTIONS_GLOBAL] ?? {})
}

/**
 * @param props - sidebar geometry, settings navigation, and localized copy.
 * @returns the sidebar launcher button and its menu.
 */
export function Launcher({ wide, settingsShortcut, openSettings, t }: LauncherProps) {
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const close = useCallback((): void => { setOpen(false) }, [])
  const select = useCallback((id: string): void => {
    setOpen(false)
    if (id === 'settings') {
      trigger.current?.focus()
      openSettings()
      return
    }
    window.open(readOptions().feedbackUrl, '_blank', 'noopener,noreferrer')
  }, [openSettings])
  return <div className={css.root}>
    <Menu open={open} side="top" portal autoFocus className={css.anchor} listClassName={css.menu}
      anchor={<button ref={trigger} type="button" className={css.trigger} data-collapsed={!wide}
        aria-label={t('menu')} aria-haspopup="menu" aria-expanded={open}
        onClick={() => { setOpen(value => !value) }}>
        <IconEllipsisOutlineMedium size={14} />
        {wide && <span className={css.label}>{t('menu')}</span>}
      </button>}
      items={[
        { id: 'settings', label: t('settings'), icon: <IconSettingsOutlineRegular size={14} />,
          ...(settingsShortcut === undefined ? {} : { shortcut: settingsShortcut }) },
        { id: 'feedback', label: t('feedback'), icon: <IconPaperPlaneOutlineRegular size={14} /> },
      ]}
      onClose={close}
      onSelect={select} />
  </div>
}
