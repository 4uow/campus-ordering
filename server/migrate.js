import { resolve } from 'node:path'
import { startPostgres } from './postgres.js'
import { openDatabase } from './db.js'
import { importSqlite } from './import-sqlite.js'

const postgres = await startPostgres()
let db
try {
  db = await openDatabase(postgres.config)
  console.log(
    '已导入 PostgreSQL：',
    await importSqlite(db, resolve(process.argv[2] || 'data/orders.sqlite')),
  )
} finally {
  if (db) await db.end()
  await postgres.stop()
}
