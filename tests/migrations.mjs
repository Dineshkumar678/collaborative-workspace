// Run via stdin in the local Compose app container, using its compiled startup runner.
import assert from 'node:assert/strict'
import { cp, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { postgresDocuments } from './dist/server/documents.js'
import { Client } from 'pg'
import { v7 as uuidv7 } from 'uuid'
import { migrate } from './dist/server/migrate.js'

const db = new Client()
const schema = 'migration_test_' + uuidv7().replaceAll('-', '')
await db.connect()
try {
  await db.query('CREATE SCHEMA ' + schema)
  await db.query('SET search_path TO ' + schema)
  const dir = await mkdtemp(join(tmpdir(), 'folio-migrations-'))
  try {
    const history = async () => (await db.query('SELECT name FROM schema_migrations ORDER BY id')).rows.map(r => r.name)
    // Concurrent cold starts should apply each packaged file exactly once.
    const previousOptions = process.env.PGOPTIONS
    process.env.PGOPTIONS = '-c search_path=' + schema
    try {
      await Promise.all([migrate(), migrate()])
    } finally {
      if (previousOptions === undefined) delete process.env.PGOPTIONS
      else process.env.PGOPTIONS = previousOptions
    }
    assert.deepEqual((await history()).slice(0, 2), ['001_create_users', '002_create_documents'])
    const owner = uuidv7()
    await db.query("INSERT INTO users(id, display_name) VALUES ($1, 'Priya')", [owner])
    await assert.rejects(db.query("INSERT INTO users(id, display_name) VALUES ($1, ' priya ')", [uuidv7()]), { code: '23505' })
    await assert.rejects(db.query("UPDATE users SET session_hash = 'unpaired'"), { code: '23514' })
    const insert = 'INSERT INTO documents(id, owner_id) VALUES ($1, $2) RETURNING title'
    assert.equal((await db.query(insert, [uuidv7(), owner])).rows[0].title, 'Untitled document')
    await db.query(insert, [uuidv7(), owner])
    await assert.rejects(db.query(insert, [uuidv7(), uuidv7()]), { code: '23503' })
    await assert.rejects(db.query("UPDATE documents SET title = '   '"), { code: '23514' })
    await assert.rejects(db.query("UPDATE documents SET title = repeat('a', 256)"), { code: '22001' })
    assert.deepEqual(await migrate(undefined, schema), [])
    assert.equal((await db.query('SELECT id FROM documents')).rowCount, 2)

    const member = uuidv7()
    await db.query("INSERT INTO users(id, display_name) VALUES ($1, 'Rahul')", [member])
    const { list } = postgresDocuments(db)
    const owned = await list(owner)
    assert.equal(owned.length, 2)
    assert.equal(owned[0].role, 'owner')
    assert.deepEqual(await list(member), [])
    const shared = owned[0].id
    const grants = []
    for (const role of ['viewer', 'editor']) {
      const link = uuidv7()
      grants.push(link)
      await db.query('INSERT INTO share_links(id,document_id,token_hash,role) VALUES ($1,$2,$3,$4)', [link,shared,randomBytes(32),role])
      await db.query('INSERT INTO document_access(user_id,link_id) VALUES ($1,$2)', [member,link])
    }
    assert.deepEqual((await list(member)).map(d => [d.id,d.role]), [[shared,'editor']])
    await db.query('DELETE FROM share_links WHERE id=$1',[grants[1]])
    assert.equal((await list(member))[0].role, 'viewer')
    await db.query('DELETE FROM share_links WHERE id=$1',[grants[0]])
    assert.deepEqual(await list(member), [])
    await db.query('UPDATE documents SET updated_at = now()')
    assert.deepEqual((await list(owner)).map(d => d.id), owned.map(d => d.id).sort().reverse())

    const documents = postgresDocuments(db)
    const another = await documents.create(owner)
    await db.query('INSERT INTO share_links(id,document_id,token_hash,role) VALUES ($1,$2,$3,$4)',
      [grants[0],another.id,randomBytes(32),'editor'])
    await db.query('INSERT INTO document_access(user_id,link_id) VALUES ($1,$2)', [member,grants[0]])
    assert.equal(await documents.rename(another.id, member, 'New title'), undefined)
    assert.equal(await documents.remove(another.id, member), false)
    assert.equal(await documents.remove(another.id, owner), true)
    assert.equal((await db.query('SELECT * FROM document_access')).rowCount, 0)
    assert.equal((await db.query('SELECT * FROM share_links')).rowCount, 0)
    assert.equal((await list(owner)).length, 2)

    // Inject a failure after DDL in a copy of the migrations. Never edit real files.
    await cp('migrations', dir, { recursive: true })
    const before = await history()
    await writeFile(join(dir, '9001_first.sql'), 'CREATE TABLE first_step (id int);')
    const second = join(dir, '9002_second.sql')
    await writeFile(second, 'CREATE TABLE second_step (id int); SELECT 1 / 0;')
    await writeFile(join(dir, '9003_last.sql'), 'CREATE TABLE last_step (id int);')
    await assert.rejects(migrate(dir, schema), /division by zero/)
    assert.deepEqual(await history(), [...before, '9001_first'])
    const steps = await db.query("SELECT to_regclass('second_step') AS failed, to_regclass('last_step') AS later")
    assert.deepEqual(steps.rows[0], {failed: null, later: null})
    await writeFile(second, 'CREATE TABLE second_step (id int);')
    assert.deepEqual((await migrate(dir, schema)).map(m => m.name), ['9002_second', '9003_last'])
    assert.deepEqual(await history(), [...before, '9001_first', '9002_second', '9003_last'])
    console.log('Passed migration checks: locking, constraints, repeat startup, rollback and retry.')
  } finally {
    await rm(dir, {recursive: true, force: true})
  }
} finally {
  try {
    await db.query('DROP SCHEMA IF EXISTS ' + schema + ' CASCADE')
  } finally {
    await db.end()
  }
}
