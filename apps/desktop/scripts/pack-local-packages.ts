/** Stage local-branded DSH packages for unsigned Desktop builds without a publication record. */

import { resolve } from 'node:path'
import { parseArgs } from 'node:util'
import {
  readClientBuildRecord,
  repositoryClientBuildEnvironment,
  resolveClientBuildEnvironment,
} from '../../../scripts/client-build-environment.ts'
import { pnpmInvocation } from '../../../scripts/pnpm-invocation.ts'
import { releaseFamily } from '../../../scripts/release/families.ts'
import { packFamilyMembers, parsePackConcurrency } from '../../../scripts/release/pack.ts'
import { runConcurrent } from '../../../scripts/release/process.ts'

/** Private workspace packages the brand bundle depends on at runtime, outside the dsh release family. */
const RUNTIME_PACK_FILTERS = ['@thaumoctopus/workbench', '@thaumoctopus/platform-bridge']

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: { out: { type: 'string' }, concurrency: { type: 'string' } },
    allowPositionals: false,
  })
  if (values.out === undefined) throw new Error('desktop local pack: --out must name the package staging directory')
  const concurrency = parsePackConcurrency(values.concurrency)
  const root = process.cwd()
  const environment = resolveClientBuildEnvironment(repositoryClientBuildEnvironment(root), 'local')
  readClientBuildRecord(root, environment)
  const destination = resolve(root, values.out)
  const packed = await packFamilyMembers(root, releaseFamily('dsh'), destination, concurrency)
  // The brand bundle resolves its plugin dependencies from runtime dependencies, so the
  // private packages must also be staged for the Desktop package closure.
  for (const filter of RUNTIME_PACK_FILTERS) {
    const pack = pnpmInvocation(['pack', `--filter=${filter}`, '--pack-destination', destination])
    await runConcurrent(pack.command, pack.args)
  }
  console.log(`desktop local pack: ${String(packed.length)} tarball(s) in ${destination}`)
}

await main()
