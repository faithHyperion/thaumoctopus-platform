/** The signed-in account summary card atop the Workbench page. */
import { useCallback, useState } from 'react'
import { IconRefreshOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { ControlPlaneUser } from './control-plane.ts'
import { ACCOUNT_MOCK } from './mock.ts'
import { RedeemDialog } from './RedeemDialog.tsx'
import css from './WorkbenchPage.module.css'

interface AccountPanelProps extends PropsLocale<'workbench'> {
  readonly user: ControlPlaneUser
  readonly loading: boolean
  readonly logout: () => Promise<void>
  readonly refresh: () => Promise<void>
}

/**
 * Account overview card: display name and plan from the real Control Plane
 * session, balance and usage from `ACCOUNT_MOCK` demo data until the backend
 * endpoints land, plus the redeem-code dialog stub.
 */
export function AccountPanel({ user, loading, logout, refresh, t }: AccountPanelProps) {
  const [redeemOpen, setRedeemOpen] = useState(false)
  const [usageDetailsOpen, setUsageDetailsOpen] = useState(false)
  const closeRedeem = useCallback(() => { setRedeemOpen(false) }, [])
  const { balance, usage } = ACCOUNT_MOCK
  const displayName = user.email.split('@')[0] || user.email
  const currency = balance.currency === 'CNY' ? '¥' : balance.currency

  return (
    <section className={css.accountPanel}>
      <div className={css.accountMain}>
        <span className={css.accountAvatar} aria-hidden="true">{displayName.slice(0, 1).toUpperCase()}</span>
        <div className={css.accountIdentity}>
          <strong className={css.displayName} title={user.email}>{displayName}</strong>
          <span className={css.accountEmail}>{user.email}</span>
        </div>
        <span className={css.planBadge}>{user.plan}</span>
        {loading && <span className={css.catalogHint}>{t('loading')}</span>}
        <div className={css.accountActions}>
          <button type="button" className={css.catalogAction} onClick={() => { void refresh() }}>
            <IconRefreshOutlineRegular size={14} />
            <span>{t('refresh')}</span>
          </button>
          <button type="button" className={css.catalogAction} onClick={() => { void logout() }}>
            <span>{t('signOut')}</span>
          </button>
        </div>
      </div>

      <div className={css.accountStats}>
        <div className={css.stat}>
          <span className={css.statLabel}>{t('balanceLabel')}</span>
          <span className={css.statValue}>{currency} {balance.amount.toFixed(2)}</span>
          <span className={css.demoTag}>{t('demoData')}</span>
          <button type="button" className={css.catalogAction} onClick={() => { setRedeemOpen(true) }}>
            <span>{t('redeem')}</span>
          </button>
        </div>
        <div className={css.stat}>
          <span className={css.statLabel}>{t('usageTitle')}</span>
          {usage.items.map(item => (
            <div className={css.usageRow} key={item.key}>
              <span>{item.label}</span>
              <span>{item.used} / {item.quota}</span>
            </div>
          ))}
          <span className={css.demoTag}>{t('demoData')}</span>
          <button
            type="button"
            className={css.catalogAction}
            onClick={() => { setUsageDetailsOpen(current => !current) }}
          >
            <span>{t('usageDetails')}</span>
          </button>
          {usageDetailsOpen && <span className={css.catalogHint}>{t('comingSoon')}</span>}
        </div>
      </div>

      {redeemOpen && <RedeemDialog t={t} onClose={closeRedeem} />}
    </section>
  )
}
