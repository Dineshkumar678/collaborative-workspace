import { runner } from 'node-pg-migrate'
import { resolve } from 'node:path'

export function migrate(dir = resolve('migrations'), schema = 'public') {
  return runner({
    // pg reads the same PG* environment variables as the API pool.
    databaseUrl: { connectionTimeoutMillis: 10000 },
    dir,
    schema,
    migrationsTable: 'schema_migrations',
    direction: 'up',
    singleTransaction: false,
    advisoryLockMode: 'wait',
    checkOrder: true,
  })
}
