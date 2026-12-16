/** Filesystem ownership for the Electron-managed desktop installation. */

import { join } from 'node:path'
import { resolveDshHome } from '@deepseek-ai/dsh-home-paths'
import { readDesktopProductIdentity } from './product-identity.ts'

/** Stable desktop installation paths under the shared Harness home. */
export interface DesktopPaths {
  readonly profile: string
  readonly lock: string
}

/**
 * Resolve every Electron-owned path without changing the shared data roots.
 * @param dshHome - Harness home shared with npm-installed dsh.
 * @param profileName - Profile directory name this client owns under `profiles`.
 * @returns immutable desktop path set.
 */
export function resolveDesktopPaths(
  dshHome: string = resolveDshHome(),
  profileName: string = readDesktopProductIdentity().profileName,
): DesktopPaths {
  const profile = join(dshHome, 'profiles', profileName)
  return {
    profile,
    lock: join(profile, 'lock'),
  }
}
