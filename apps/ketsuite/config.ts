// The one thing the framework cannot do for a deployment: reach a driver.
//
// ketjs ships SQLite, which it owns. Postgres lives in its own package, and a
// framework that depended on it would be a cycle — so the deployment imports it, and the
// zero-dep audit is what keeps that honest rather than a comment.

import type { OpenStore } from '@faifoapp/ketjs'
import { sqliteStore } from '@faifoapp/ketjs'

export const openStore: OpenStore = async (config) => {
  if (!config.databaseUrl) return sqliteStore(config)
  const { postgresAdapter } = await import('@faifoapp/ketjs-postgres')
  const adapter = postgresAdapter(config.databaseUrl)
  await adapter.open()
  return adapter
}
