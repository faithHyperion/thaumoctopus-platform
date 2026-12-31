/**
 * Placeholder account data shown until the Control Plane exposes balance and
 * usage endpoints. Everything here is demo data — replace these constants
 * with real fetches once the backend ships `GET /v1/me/balance` and
 * `GET /v1/me/usage` (shapes intentionally match the planned API).
 */

/** One quota dimension of the usage summary. */
export interface UsageQuotaItem {
  readonly key: string
  readonly label: string
  readonly used: number
  readonly quota: number
}

/** Balance and usage placeholders for the account panel. */
export interface AccountMock {
  readonly balance: { readonly currency: string; readonly amount: number }
  readonly usage: { readonly period: string; readonly items: readonly UsageQuotaItem[] }
}

export const ACCOUNT_MOCK: AccountMock = {
  balance: { currency: 'CNY', amount: 128.0 },
  usage: {
    period: 'monthly',
    items: [{ key: 'plugin_installs', label: '插件安装', used: 32, quota: 100 }],
  },
}
