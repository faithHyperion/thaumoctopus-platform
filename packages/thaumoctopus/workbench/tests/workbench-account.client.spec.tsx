// @vitest-environment jsdom
/** The account panel shows real identity plus demo balance/usage; register and redeem are validated stubs. */
import { cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { makeTranslate } from '@deepseek-ai/dsh-client-test-runtime'
import { AccountPanel } from '../src/client/AccountPanel.tsx'
import { RegisterForm } from '../src/client/RegisterForm.tsx'
import { en } from '../src/client/locales.ts'

afterEach(cleanup)

const USER = { id: 1, email: 'admin@example.com', plan: 'enterprise', role: 'admin', status: 'active' }

function panel() {
  const logout = vi.fn(async () => {})
  const refresh = vi.fn(async () => {})
  const view = render(
    <AccountPanel t={makeTranslate(en)} user={USER} loading={false} logout={logout} refresh={refresh} />,
  )
  return { view, logout, refresh }
}

it('shows the real identity with the demo balance and usage', () => {
  const { view } = panel()
  expect(view.getByText('admin')).toBeTruthy()
  expect(view.getByText('admin@example.com')).toBeTruthy()
  expect(view.getByText('enterprise')).toBeTruthy()
  expect(view.getByText('¥ 128.00')).toBeTruthy()
  expect(view.getAllByText(en.demoData).length).toBeGreaterThan(0)
  expect(view.getByText('32 / 100')).toBeTruthy()
})

it('opens the redeem dialog and shows the stub hint without any request', () => {
  const { view } = panel()
  fireEvent.click(view.getByRole('button', { name: en.redeem }))
  expect(view.getByText(en.redeemTitle)).toBeTruthy()
  const submit = view.getByRole('button', { name: en.redeemSubmit })
  expect((submit as HTMLButtonElement).disabled).toBe(true)
  fireEvent.change(view.getByPlaceholderText(en.redeemPlaceholder), { target: { value: 'ABCD-1234' } })
  fireEvent.click(view.getByRole('button', { name: en.redeemSubmit }))
  expect(view.getByText(en.redeemStubHint)).toBeTruthy()
  fireEvent.click(view.getByRole('button', { name: en.close }))
  expect(view.queryByText(en.redeemTitle)).toBeNull()
})

it('registers only after frontend validation passes and shows the stub hint', () => {
  const onBack = vi.fn()
  const view = render(<RegisterForm t={makeTranslate(en)} onBack={onBack} />)

  // Password too short.
  fireEvent.change(view.getByLabelText(en.password), { target: { value: 'short' } })
  fireEvent.change(view.getByLabelText(en.confirmPassword), { target: { value: 'short' } })
  fireEvent.submit(view.getByRole('button', { name: en.register }).closest('form')!)
  expect(view.getByText(en.passwordTooShort)).toBeTruthy()

  // Mismatched confirmation.
  fireEvent.change(view.getByLabelText(en.password), { target: { value: 'long-enough' } })
  fireEvent.change(view.getByLabelText(en.confirmPassword), { target: { value: 'different' } })
  fireEvent.submit(view.getByRole('button', { name: en.register }).closest('form')!)
  expect(view.getByText(en.passwordMismatch)).toBeTruthy()
  expect(view.queryByText(en.registerStubHint)).toBeNull()

  // Valid input: stub hint, still no request.
  fireEvent.change(view.getByLabelText(en.confirmPassword), { target: { value: 'long-enough' } })
  fireEvent.submit(view.getByRole('button', { name: en.register }).closest('form')!)
  expect(view.getByText(en.registerStubHint)).toBeTruthy()

  fireEvent.click(view.getByRole('button', { name: en.backToSignIn }))
  expect(onBack).toHaveBeenCalled()
})

it('signs out and refreshes from the account panel', async () => {
  const { view, logout, refresh } = panel()
  fireEvent.click(view.getByRole('button', { name: en.signOut }))
  await vi.waitFor(() => { expect(logout).toHaveBeenCalled() })
  fireEvent.click(view.getByRole('button', { name: en.refresh }))
  await vi.waitFor(() => { expect(refresh).toHaveBeenCalled() })
})
