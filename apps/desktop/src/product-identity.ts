/** Deployment identity a packaged Desktop build substitutes for the official client. */

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { app } from 'electron'

/**
 * Identity the installed client uses for the paths and protocol it owns on a
 * shared machine. Two clients built from this shell stay independent only when
 * every field differs, so each one names its own installation instead of
 * relying on the official defaults.
 */
export interface DesktopProductIdentity {
  /** Name shown by the About panel and registered with the operating system. */
  readonly productName: string
  /** URL scheme this client claims for `scheme://open`. */
  readonly urlScheme: string
  /** Profile directory name under `<harness home>/profiles`. */
  readonly profileName: string
  /** Default Harness home directory name under the operating-system home. */
  readonly homeDirName: string
  /** True when every field keeps the official default, so the client is the official one. */
  readonly official: boolean
}

/** Identity the official client ships with, which is also the default for every field. */
export const OFFICIAL_PRODUCT_IDENTITY: DesktopProductIdentity = {
  productName: 'DeepSeek Harness',
  urlScheme: 'dsh',
  profileName: 'desktop',
  homeDirName: '.dsh',
  official: true,
}

function record(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined
}

function field(value: Record<string, unknown> | undefined, name: string, fallback: string): string {
  const candidate = value?.[name]
  return typeof candidate === 'string' && candidate.trim() !== '' ? candidate.trim() : fallback
}

/**
 * Resolve the deployment identity a packaged manifest declares.
 *
 * Packaging writes `productName` and `dshDesktopIdentity` through
 * electron-builder's `extraMetadata`, so an official build without them keeps
 * the official identity and an installed product build names its own.
 * @param manifest - parsed packaged `package.json`.
 * @returns the deployment identity; missing or blank fields keep the official value.
 */
export function resolveDesktopProductIdentity(manifest: unknown): DesktopProductIdentity {
  const root = record(manifest)
  const declared = record(root?.dshDesktopIdentity)
  const identity = {
    productName: field(root, 'productName', OFFICIAL_PRODUCT_IDENTITY.productName),
    urlScheme: field(declared, 'urlScheme', OFFICIAL_PRODUCT_IDENTITY.urlScheme),
    profileName: field(declared, 'profileName', OFFICIAL_PRODUCT_IDENTITY.profileName),
    homeDirName: field(declared, 'homeDirName', OFFICIAL_PRODUCT_IDENTITY.homeDirName),
  }
  const official = identity.productName === OFFICIAL_PRODUCT_IDENTITY.productName
    && identity.urlScheme === OFFICIAL_PRODUCT_IDENTITY.urlScheme
    && identity.profileName === OFFICIAL_PRODUCT_IDENTITY.profileName
    && identity.homeDirName === OFFICIAL_PRODUCT_IDENTITY.homeDirName
  return { ...identity, official }
}

/**
 * Read the identity of the running client from its own manifest.
 * @returns the deployment identity; an unreadable or official manifest keeps the official identity.
 */
export function readDesktopProductIdentity(): DesktopProductIdentity {
  try {
    return resolveDesktopProductIdentity(JSON.parse(readFileSync(join(app.getAppPath(), 'package.json'), 'utf8')))
  } catch (error) {
    // An unpackaged checkout reads the shell's own manifest and keeps the official identity.
    console.warn('desktop: product identity unavailable, using the official one', error)
    return resolveDesktopProductIdentity(undefined)
  }
}
