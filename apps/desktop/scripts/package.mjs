import { packager } from '@electron/packager'
import { copyFile, mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { spawn } from 'node:child_process'

const root = resolve(import.meta.dirname, '../..')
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
      '--config.auto-install-peers=false',
      '--config.confirmModulesPurge=false',
      runtime,
    ])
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
