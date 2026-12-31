/** Sign-up form shown from the login view. A stub until the Control Plane exposes `POST /v1/auth/register`. */
import { useState } from 'react'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import css from './WorkbenchPage.module.css'

/** Minimum accepted password length (frontend-only until registration lands). */
const MIN_PASSWORD_LENGTH = 8

interface RegisterFormProps extends PropsLocale<'workbench'> {
  /** Return to the sign-in view. */
  readonly onBack: () => void
}

/**
 * Registration form with full frontend validation. Submit is a stub: it never
 * sends a request, it shows a "coming soon" hint after validation passes.
 */
export function RegisterForm({ t, onBack }: RegisterFormProps) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [invite, setInvite] = useState('')
  const [error, setError] = useState<string | undefined>(undefined)
  const [submitted, setSubmitted] = useState(false)

  const submit = (): void => {
    if (password.length < MIN_PASSWORD_LENGTH) {
      setError(t('passwordTooShort'))
      return
    }
    if (password !== confirm) {
      setError(t('passwordMismatch'))
      return
    }
    setError(undefined)
    setSubmitted(true)
  }

  return (
    <form
      className={`${css.loginForm} ${css.registerForm}`}
      onSubmit={(event) => { event.preventDefault(); submit() }}
    >
      <label>
        <span>{t('email')}</span>
        <input type="email" value={email} onChange={(event) => { setEmail(event.target.value) }} required />
      </label>
      <label>
        <span>{t('password')}</span>
        <input
          type="password"
          value={password}
          onChange={(event) => { setPassword(event.target.value) }}
          autoComplete="new-password"
          minLength={MIN_PASSWORD_LENGTH}
          required
        />
      </label>
      <label>
        <span>{t('confirmPassword')}</span>
        <input
          type="password"
          value={confirm}
          onChange={(event) => { setConfirm(event.target.value) }}
          autoComplete="new-password"
          required
        />
      </label>
      <label>
        <span>{t('inviteCode')}</span>
        <input value={invite} onChange={(event) => { setInvite(event.target.value) }} />
      </label>
      {error !== undefined && <p className={css.formError} role="alert">{error}</p>}
      {submitted && <p className={css.formHint} role="status">{t('registerStubHint')}</p>}
      <div className={css.registerActions}>
        <button className={css.loginButton} type="submit">
          <span>{t('register')}</span>
        </button>
        <button type="button" className={css.catalogAction} onClick={onBack}>
          <span>{t('backToSignIn')}</span>
        </button>
      </div>
    </form>
  )
}
