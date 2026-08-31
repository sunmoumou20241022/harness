import {
  app,
  BrowserWindow,
  dialog,
  shell,
  type WebContents,
} from 'electron'
import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join, resolve } from 'node:path'

const PRODUCT_NAME = 'Minke'
const BACKGROUND_COLOR = '#0b1220'
const READY_PATTERN = /dsh web:\s+(http:\/\/127\.0\.0\.1:\d+)/u
const MAX_OUTPUT = 64 * 1024
const STARTUP_TIMEOUT_MS = 90_000
const SHUTDOWN_TIMEOUT_MS = 5_000

let mainWindow: BrowserWindow | undefined
let harness: ChildProcess | undefined
let harnessUrl: string | undefined
let harnessOutput = ''
let stopping = false
let shutdownStarted = false

function repositoryRoot(): string {
  const configured = process.env.DSH_DESKTOP_ROOT
  return configured === undefined || configured === ''
    ? resolve(app.getAppPath(), '..', '..')
    : resolve(configured)
}

function runtimeRoot(): string {
  if (!app.isPackaged) return repositoryRoot()
  return join(process.resourcesPath, 'runtime')
}

function useElectronAsNode(): boolean {
  return process.env.DSH_DESKTOP_NODE === undefined
}

function childExecutable(): string {
  return process.env.DSH_DESKTOP_NODE ?? process.execPath
}

function childEnvironment(): NodeJS.ProcessEnv {
  const environment: NodeJS.ProcessEnv = {
    ...process.env,
    DSH_HOME: join(app.getPath('userData'), 'dsh'),
  }
  if (useElectronAsNode()) environment.ELECTRON_RUN_AS_NODE = '1'
  return environment
}

function childArguments(): string[] {
  const root = runtimeRoot()
  if (app.isPackaged) {
    const entry = join(root, 'lib', 'bin.js')
    if (!existsSync(entry)) {
      throw new Error(`packaged DSH runtime is missing ${entry}`)
    }
    return [
      '--expose-internals',
      entry,
      'web',
      '--no-open',
      '--host',
      '127.0.0.1',
      '--port',
      '0',
    ]
  }
  return [
    '--expose-internals',
    '--import',
    'tsx/esm',
    join(root, 'apps', 'cli', 'src', 'bin.ts'),
    'web',
    '--no-open',
    '--host',
    '127.0.0.1',
    '--port',
    '0',
  ]
}

function capture(chunk: string): void {
  harnessOutput = `${harnessOutput}${chunk}`.slice(-MAX_OUTPUT)
  const match = READY_PATTERN.exec(harnessOutput)
  if (match?.[1] === undefined || harnessUrl !== undefined) return
  const url = new URL(match[1])
  if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || url.port === '') {
    return
  }
  harnessUrl = url.origin
}

function isHarnessUrl(value: string): boolean {
  if (harnessUrl === undefined) return false
  try {
    return new URL(value).origin === harnessUrl
  } catch {
    return false
  }
}

function canOpenExternally(value: string): boolean {
  try {
    return ['https:', 'http:', 'mailto:'].includes(new URL(value).protocol)
  } catch {
    return false
  }
}

/**
 * Open an external URL in Google Chrome on macOS; fall back to the system
 * default browser when Chrome is missing or the platform `open` fails.
 * Other platforms keep the default-browser behavior.
 */
function openExternally(url: string): void {
  if (process.platform === 'darwin') {
    const child = spawn('open', ['-a', 'Google Chrome', url], { stdio: 'ignore' })
    child.once('error', () => void shell.openExternal(url))
    child.once('exit', code => {
      if (code !== 0) void shell.openExternal(url)
    })
    return
  }
  void shell.openExternal(url)
}

function protectNavigation(webContents: WebContents): void {
  webContents.on('will-navigate', (event, url) => {
    if (isHarnessUrl(url)) return
    event.preventDefault()
    if (canOpenExternally(url)) openExternally(url)
  })
  webContents.setWindowOpenHandler(({ url }) => {
    if (isHarnessUrl(url)) return { action: 'allow' }
    if (canOpenExternally(url)) openExternally(url)
    return { action: 'deny' }
  })
}

function createWindow(): BrowserWindow {
  const window = new BrowserWindow({
    title: PRODUCT_NAME,
    minWidth: 960,
    minHeight: 640,
    width: 1280,
    height: 840,
    show: false,
    backgroundColor: BACKGROUND_COLOR,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
    },
  })
  protectNavigation(window.webContents)
  window.once('ready-to-show', () => {
    window.show()
  })
  window.on('closed', () => {
    if (mainWindow === window) mainWindow = undefined
  })
  mainWindow = window
  return window
}

async function loadHarnessPage(): Promise<void> {
  if (mainWindow === undefined || harnessUrl === undefined) return
  await mainWindow.loadURL(harnessUrl)
}

async function waitForHarness(): Promise<string> {
  if (harnessUrl !== undefined) return harnessUrl
  return await new Promise<string>((resolvePromise, reject) => {
    let settled = false
    const finish = (error?: Error): void => {
      if (settled) return
      settled = true
      clearTimeout(timeout)
      harness?.off('error', onError)
      harness?.off('exit', onExit)
      harness?.stdout?.off('data', inspect)
      harness?.stderr?.off('data', inspect)
      if (error === undefined && harnessUrl !== undefined) resolvePromise(harnessUrl)
      else reject(error ?? new Error('Harness did not publish a URL'))
    }
    const inspect = (): void => {
      if (harnessUrl !== undefined) finish()
    }
    const onError = (error: Error): void => {
      finish(error)
    }
    const onExit = (code: number | null, signal: NodeJS.Signals | null): void => {
      finish(new Error(`Harness exited before readiness (code ${String(code)}, signal ${String(signal)})\n${harnessOutput}`))
    }
    const timeout = setTimeout(() => {
      finish(new Error(`Harness did not become ready within ${String(STARTUP_TIMEOUT_MS)} ms\n${harnessOutput}`))
    }, STARTUP_TIMEOUT_MS)
    harness?.once('error', onError)
    harness?.once('exit', onExit)
    harness?.stdout?.on('data', inspect)
    harness?.stderr?.on('data', inspect)
    if (harnessUrl !== undefined) finish()
  })
}

async function startHarness(): Promise<void> {
  harnessOutput = ''
  harnessUrl = undefined
  harness = spawn(childExecutable(), childArguments(), {
    cwd: runtimeRoot(),
    env: childEnvironment(),
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: process.platform !== 'win32',
    windowsHide: true,
  })
  harness.stdout?.setEncoding('utf8')
  harness.stderr?.setEncoding('utf8')
  harness.stdout?.on('data', (chunk: string) => {
    capture(chunk)
  })
  harness.stderr?.on('data', (chunk: string) => {
    capture(chunk)
  })
  harness.on('exit', (code, signal) => {
    if (stopping || harness === undefined) return
    console.error(`Minke Harness exited (code ${String(code)}, signal ${String(signal)})`)
    if (harnessUrl !== undefined && mainWindow !== undefined && !mainWindow.isDestroyed()) {
      void dialog.showMessageBox(mainWindow, {
        type: 'error',
        title: 'Harness stopped',
        message: 'The local Harness process stopped unexpectedly.',
        detail: harnessOutput,
        buttons: ['Quit'],
      }).finally(() => {
        app.quit()
      })
    }
  })
  await waitForHarness()
}

function signalHarness(signal: NodeJS.Signals): void {
  const child = harness
  if (child?.pid === undefined || child.exitCode !== null) return
  try {
    if (process.platform === 'win32') child.kill(signal)
    else process.kill(-child.pid, signal)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error
  }
}

async function stopHarness(): Promise<void> {
  const child = harness
  if (child === undefined) return
  stopping = true
  signalHarness('SIGTERM')
  await new Promise<void>((resolvePromise) => {
    if (child.exitCode !== null || child.signalCode !== null) {
      resolvePromise()
      return
    }
    const timeout = setTimeout(() => {
      signalHarness('SIGKILL')
      resolvePromise()
    }, SHUTDOWN_TIMEOUT_MS)
    child.once('exit', () => {
      clearTimeout(timeout)
      resolvePromise()
    })
  })
  harness = undefined
}

async function bootstrap(): Promise<void> {
  app.setName(PRODUCT_NAME)
  if (!app.requestSingleInstanceLock()) {
    app.quit()
    return
  }
  app.on('second-instance', () => {
    mainWindow?.show()
    mainWindow?.focus()
  })
  await app.whenReady()
  createWindow()
  await startHarness()
  await loadHarnessPage()
  app.on('activate', () => {
    if (mainWindow === undefined) createWindow()
    else {
      mainWindow.show()
      mainWindow.focus()
    }
  })
}

app.on('before-quit', (event) => {
  if (shutdownStarted) return
  event.preventDefault()
  shutdownStarted = true
  void stopHarness().finally(() => {
    app.quit()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

void bootstrap().catch((error: unknown) => {
  console.error('Minke startup failed:', error)
  dialog.showErrorBox('Minke failed to start', error instanceof Error ? error.stack ?? error.message : String(error))
  app.quit()
})
