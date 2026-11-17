import pg from 'pg'
import { inject } from 'vitest'
import { randomBytes } from 'node:crypto'
import { openDatabase } from '../server/db.js'

export async function testDatabase() {
  const config = inject('postgres')
  const schema = 'test_' + randomBytes(10).toString('hex')
  const admin = new pg.Pool(config)
  await admin.query('CREATE SCHEMA ' + schema)
  return {
    open: () => openDatabase({ ...config, options: '-c search_path=' + schema }),
    dispose: async () => {
      await admin.query('DROP SCHEMA ' + schema + ' CASCADE')
      await admin.end()
    },
  }
}
