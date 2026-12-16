/** Sidebar launcher copy; English is the fallback for locales this package omits. */
export const en = {
  menu: 'More',
  settings: 'Settings',
  feedback: 'Send feedback',
}

/** Chinese launcher copy. */
export const zh: { [Key in keyof typeof en]: string } = {
  menu: '更多',
  settings: '设置',
  feedback: '意见反馈',
}

/** Localized launcher keys. */
export type LauncherKey = keyof typeof en
