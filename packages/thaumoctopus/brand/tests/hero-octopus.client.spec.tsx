// @vitest-environment jsdom
/** The octopus frame decorates only the blank home and leaves the wrapped body untouched. */
import type { ThemeSnapshot } from '@deepseek-ai/dsh-client-ui-theme/client'
import { cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { HeroOctopus } from '../src/client/HeroOctopus.tsx'

const theme: ThemeSnapshot = {
  preference: 'light', fontSizes: { text: 14, code: 11, terminal: 13 }, fontFamilies: { text: '', code: '', terminal: '' },
  active: { id: 'light', colorScheme: 'light', tokens: {} }, themes: [], revision: 0,
}
const useTheme = <T,>(select: (snapshot: ThemeSnapshot) => T): T => select(theme)

afterEach(cleanup)

it('attaches the decoration canvas while the blank home is shown', () => {
  const { container } = render(
    <HeroOctopus hero useTheme={useTheme}><p>home body</p></HeroOctopus>,
  )
  expect(container.querySelector('canvas[data-home-octopus]')).not.toBeNull()
  expect(container.textContent).toBe('home body')
})

it('omits the decoration canvas once the session fills the body', () => {
  const { container } = render(
    <HeroOctopus hero={false} useTheme={useTheme}><p>session</p></HeroOctopus>,
  )
  expect(container.querySelector('canvas[data-home-octopus]')).toBeNull()
  expect(container.textContent).toBe('session')
})

it('keeps the wrapped body intact when blank space is clicked', () => {
  const { container } = render(
    <HeroOctopus hero useTheme={useTheme}><button>send</button></HeroOctopus>,
  )
  fireEvent.click(container.querySelector('div') as Element)
  expect(container.textContent).toBe('send')
  expect(container.querySelector('canvas[data-home-octopus]')).not.toBeNull()
})
