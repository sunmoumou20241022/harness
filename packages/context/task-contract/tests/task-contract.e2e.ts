import { readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import type { SessionEvent } from '@deepseek-ai/dsh-session'
import { LOADER_SMOKE_TEST_TIMEOUT_MS, runLoaderSmoke } from '@deepseek-ai/dsh-loader-smoke'

const driver = fileURLToPath(new URL(
  '../../../../examples/headless-agent/tests/fixtures/context/task-contract/driver.ts',
  import.meta.url,
))
const configPath = fileURLToPath(new URL(
  '../../../../examples/headless-agent/tests/fixtures/context/task-contract/cordis.yml',
  import.meta.url,
))
const repoTsconfig = fileURLToPath(new URL('../../../../tsconfig.json', import.meta.url))

async function jsonlFiles(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true })
  const paths = await Promise.all(entries.map(async (entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return jsonlFiles(path)
    return entry.isFile() && entry.name.endsWith('.jsonl') ? [path] : []
  }))
  return paths.flat()
}

describe('task-contract through a real headless cordis.yml', () => {
  it('persists one immutable contract joined to the first direct inbox request', async () => {
    let events: SessionEvent[] = []
    const { stderr } = await runLoaderSmoke({
      label: 'task-contract headless smoke',
      tempDirPrefix: 'task-contract-e2e-',
      binScript: driver,
      libBinScript: driver,
      configPath,
      tsconfigPath: repoTsconfig,
      inspect: async (cwd) => {
        const logs = await jsonlFiles(join(cwd, '.sessions'))
        expect(logs).toHaveLength(1)
        const lines = (await readFile(logs[0] as string, 'utf8')).trimEnd().split('\n')
        events = lines.slice(1).map(line => JSON.parse(line) as SessionEvent)
      },
    })

    expect(stderr).not.toContain('UNHANDLED')
    const splices = events.filter(
      (event): event is SessionEvent<'agent/inbox/spliced'> => event.type === 'agent/inbox/spliced'
        && event.data.inserted.some(message => message.source.kind === 'user'),
    )
    expect(splices.length).toBeGreaterThanOrEqual(2)
    const first = splices[0]!
    const second = splices[1]!
    const contracts = events.filter(
      (event): event is SessionEvent<'task/contract'> => event.type === 'task/contract',
    )
    expect(contracts).toHaveLength(1)
    const contract = contracts[0]!
    expect(contract.data.task.id).toMatch(/^task-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i)
    const firstUser = first.data.inserted.find(message => message.source.kind === 'user')!
    const secondUser = second.data.inserted.find(message => message.source.kind === 'user')!
    expect(secondUser.id).not.toBe(firstUser.id)
    expect(contract.data.task).toMatchObject({
      requestMessageId: firstUser.id,
      inboxEventSeq: first.seq,
    })
    expect(contract.seq).toBeGreaterThan(first.seq)
    expect(contract.seq).toBeLessThan(second.seq)
  }, LOADER_SMOKE_TEST_TIMEOUT_MS)
})
