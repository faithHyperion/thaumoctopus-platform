/** Redeem-code dialog. A stub until the Control Plane exposes `POST /v1/redeem`. */
import { useState } from 'react'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import css from './WorkbenchPage.module.css'

interface RedeemDialogProps extends PropsLocale<'workbench'> {
  /** Dismiss the dialog without redeeming. */
  readonly onClose: () => void
}

/**
 * Modal dialog for entering a redeem code. The submit is a stub: it validates
 * the input non-empty and shows a "coming soon" hint instead of calling the
 * backend (no endpoint exists yet).
 */
export function RedeemDialog({ t, onClose }: RedeemDialogProps) {
  const [code, setCode] = useState('')
  const [submitted, setSubmitted] = useState(false)

  return (
    <div className={css.restartOverlay} role="alertdialog" aria-modal="true">
      <div className={css.restartDialog}>
        <h3>{t('redeemTitle')}</h3>
        <input
          className={css.dialogInput}
          value={code}
          placeholder={t('redeemPlaceholder')}
          onChange={(event) => { setCode(event.target.value) }}
        />
        {submitted && <p className={css.formHint} role="status">{t('redeemStubHint')}</p>}
        <div className={css.dialogActions}>
          <button type="button" className={css.catalogAction} onClick={onClose}>
            <span>{t('close')}</span>
          </button>
          <button
            type="button"
            className={css.installButton}
            disabled={code.trim() === ''}
            onClick={() => { setSubmitted(true) }}
          >
            <span>{t('redeemSubmit')}</span>
          </button>
        </div>
      </div>
    </div>
  )
}
