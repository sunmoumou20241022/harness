import { packager } from '@electron/packager'
import { copyFile, cp, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { spawn } from 'node:child_process'

const root = resolve(import.meta.dirname, '../../..')
const appDirectory = resolve(import.meta.dirname, '..')
const runtimeVersion = '43.4.0'

function packageManagerInvocation() {
  const npmExecPath = process.env.npm_execpath
  if (npmExecPath?.includes('pnpm') === true) {
    return { command: process.execPath, args: [npmExecPath] }
  }
  return { command: 'corepack', args: ['pnpm'] }
}

async function runPackageManager(args) {
  const invocation = packageManagerInvocation()
  await new Promise((resolvePromise, reject) => {
    const child = spawn(invocation.command, [...invocation.args, ...args], {
      cwd: root,
      stdio: 'inherit',
      env: { ...process.env, CI: 'true' },
    })
    child.once('error', reject)
    child.once('exit', (code, signal) => {
      if (code === 0) resolvePromise()
      else reject(new Error(`package manager exited with ${String(code ?? signal)}`))
    })
  })
}

// The deployed runtime cannot resolve every intra-workspace contract:
// - `link:` overrides (the vendored framework packages) are skipped by
//   `pnpm deploy` entirely;
// - packages whose consumers declare them as peerDependencies (`workspace:^`)
//   have no registry to resolve against once detached from the workspace.
// In the dev tree both resolve because every member is linked. After deploy,
// walk the deployed tree's manifests, find each unmet dependency, and copy the
// owning workspace package in, repeating until no gap remains.
async function addToMap(map, candidate) {
  try {
    const parsed = JSON.parse(await readFile(join(candidate, 'package.json'), 'utf8'))
    if (typeof parsed.name === 'string') map.set(parsed.name, candidate)
  } catch { /* not a package directory */ }
}

async function workspacePackageMap() {
  const map = new Map()
  const roots = ['vendor', 'packages', join('native/landlock-run', 'packages')]
  for (const parent of roots) {
    let groups
    try { groups = await readdir(join(root, parent), { withFileTypes: true }) } catch { continue }
    for (const group of groups) {
      if (!group.isDirectory() || group.name.startsWith('.')) continue
      const groupDirectory = join(root, parent, group.name)
      // Members sit either directly under the root (vendor/cordis) or grouped
      // one level deeper (packages/skill/skill).
      if (existsSync(join(groupDirectory, 'package.json'))) {
        await addToMap(map, groupDirectory)
        continue
      }
      let members
      try { members = await readdir(groupDirectory) } catch { continue }
      for (const member of members) await addToMap(map, join(groupDirectory, member))
    }
  }
  return map
}

// Mirrors Node resolution over the deployed tree: nested node_modules while
// descending consumers, then the flat hoisted root.
function resolvesFrom(packageDirectory, name, nmRoot) {
  let current = packageDirectory
  for (;;) {
    if (current !== nmRoot && existsSync(join(current, 'node_modules', name))) return true
    if (current === nmRoot) return existsSync(join(nmRoot, name))
    const parent = dirname(current)
    if (parent === current) return false
    current = parent
  }
}

async function materializeWorkspaceGaps(runtime) {
  const nm = join(runtime, 'node_modules')
  const workspace = await workspacePackageMap()
  for (let round = 0; round < 8; round += 1) {
    const gaps = new Map()
    let stack = [nm]
    while (stack.length > 0) {
      const dir = stack.pop()
      let entries
      try { entries = await readdir(dir, { withFileTypes: true }) } catch { continue }
      for (const entry of entries) {
        if (!entry.isDirectory() || entry.name.startsWith('.')) continue
        const child = join(dir, entry.name)
        if (entry.name.startsWith('@')) { stack.push(child); continue }
        let manifest
        try { manifest = JSON.parse(await readFile(join(child, 'package.json'), 'utf8')) } catch { continue }
        stack.push(child)
        const required = Object.keys(manifest.dependencies ?? {})
        for (const [peer, meta] of Object.entries(manifest.peerDependencies ?? {})) {
          if (manifest.peerDependenciesMeta?.[peer]?.optional !== true) required.push(peer)
        }
        for (const dependency of required) {
          if (resolvesFrom(child, dependency, nm)) continue
          gaps.set(dependency, child)
        }
      }
    }
    if (gaps.size === 0) return
    for (const [name] of gaps) {
      let source = workspace.get(name)
      if (source === undefined) {
        // External package the deploy failed to place. The dev tree resolves
        // it either at the top level or inside the .pnpm virtual store
        // (strict isolation keeps non-direct deps invisible from the root).
        const flat = join(root, 'node_modules', name)
        if (existsSync(flat)) {
          source = flat
        } else {
          const store = join(root, 'node_modules', '.pnpm')
          let entries
          try { entries = await readdir(store) } catch { /* no store */ }
          const storeKey = `${name.replace('/', '+')}@`
          const match = entries?.filter(e => e.startsWith(storeKey)).sort().at(-1)
          if (!match) {
            throw new Error(`desktop: deployed runtime cannot resolve ${name} (required by ${gaps.get(name)})`)
          }
          source = join(store, match, 'node_modules', name)
        }
        await cp(source, join(nm, name), { recursive: true, dereference: true })
      } else {
        await cp(source, join(nm, name), {
          recursive: true,
          filter: copied => !copied.split(/[\\/]/).includes('node_modules'),
        })
      }
      console.log(`desktop: materialized ${name} from ${relative(root, source)}`)
    }
  }
  throw new Error('desktop: deployed runtime dependencies did not converge after 8 rounds')
}

async function main() {
  const temporaryRoot = await mkdtemp(join(tmpdir(), 'dsh-desktop-'))
  const runtime = join(temporaryRoot, 'runtime')
  const appInput = join(temporaryRoot, 'app')
  try {
    await runPackageManager([
      'deploy',
      '--filter',
      '@deepseek-ai/dsh',
      '--legacy',
      '--prod',
      '--config.node-linker=hoisted',
      // The repo declares its intra-workspace contracts as peerDependencies
      // (`workspace:^`). In the dev tree every member is linked so peers
      // resolve regardless; a deployed runtime materializes only what this
      // install step places, so peers MUST be auto-installed or every peer
      // import fails at first resolve.
      '--config.auto-install-peers=true',
      '--config.confirmModulesPurge=false',
      runtime,
    ])
    await materializeWorkspaceGaps(runtime)
    await mkdir(appInput)
    await writeFile(
      join(appInput, 'package.json'),
      `${JSON.stringify({
        name: 'minke',
        productName: 'Minke',
        version: '0.1.0-rc.8',
        main: 'main.js',
      }, null, 2)}\n`,
    )
    await copyFile(
      join(appDirectory, '.vite', 'build', 'main.js'),
      join(appInput, 'main.js'),
    )
    const products = await packager({
      dir: appInput,
      name: 'Minke',
      productName: 'Minke',
      platform: process.platform,
      arch: process.arch,
      electronVersion: runtimeVersion,
      appBundleId: 'ai.deepseek.dsh.minke',
      appCategoryType: 'public.app-category.developer-tools',
      asar: true,
      extraResource: [runtime],
      out: resolve(appDirectory, 'out'),
      overwrite: true,
      prune: false,
    })
    for (const product of products) console.log(`desktop: packaged ${product}`)
  } finally {
    await rm(temporaryRoot, { recursive: true, force: true })
  }
}

await main()
