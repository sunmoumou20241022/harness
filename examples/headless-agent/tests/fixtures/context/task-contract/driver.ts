#!/usr/bin/env node
/** Test driver that sends two direct requests through one Loader composition. */

import { boot, resolveConfigPath } from '@deepseek-ai/dsh-app-boot'
import { runFixtureTurn } from '@deepseek-ai/dsh-loader-smoke'

const configPath = process.argv[2]
if (configPath === undefined) throw new Error('task-contract driver requires a config path')

const ctx = await boot('task-contract-e2e', resolveConfigPath(configPath, undefined))
try {
  await runFixtureTurn(ctx, { task: 'first direct request' })
  await runFixtureTurn(ctx, { task: 'second direct request' })
} finally {
  await ctx.fiber.dispose()
}
