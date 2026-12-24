import { runner } from 'node-pg-migrate'
import { resolve } from 'node:path'
import { Client } from 'pg'

export async function migrate(dir = resolve('migrations'), schema?: string) {
  const db = new Client({ connectionTimeoutMillis: 10000 })
  await db.connect()
  try {
    const activeSchema = schema ?? (await db.query('SELECT current_schema() AS name')).rows[0].name
    if (!activeSchema) throw new Error('The application database role needs an active schema.')
    return await runner({
      dbClient: db,
      dir,
      schema: activeSchema,
      migrationsTable: 'schema_migrations',
      direction: 'up',
      singleTransaction: false,
      advisoryLockMode: 'wait',
      checkOrder: true,
    })
  } finally {
    await db.end()
  }
}
