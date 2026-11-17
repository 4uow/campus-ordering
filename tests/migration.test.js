import { expect, it } from 'vitest'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { testDatabase } from './database.js'
import { importSqlite } from '../server/import-sqlite.js'

it('SQLite 旧订单导入 PostgreSQL，保留身份和原金额，导入后编号继续递增', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'campus-import-'))
  const file = join(dir, 'old.sqlite')
  const source = new DatabaseSync(file)
  source.exec(`
    CREATE TABLE sessions(token TEXT,public_id TEXT,role TEXT);
    CREATE TABLE sold_out(dish_id TEXT);
    CREATE TABLE orders(id INTEGER,student TEXT,submission TEXT,pickup_at TEXT,total INTEGER,status TEXT,created_at TEXT);
    CREATE TABLE items(id INTEGER,order_id INTEGER,dish TEXT,variant TEXT,price INTEGER,quantity INTEGER,
      dish_id TEXT,state TEXT,reported_at TEXT,resolved_at TEXT);
    INSERT INTO sessions VALUES('original-token','student','student');
    INSERT INTO sold_out VALUES('chicken-rice');
    INSERT INTO orders VALUES(7,'student','submission','2030-01-01',3200,'cooking','2026-11-12');
    INSERT INTO items VALUES(10,7,'风味鸡肉饭','标准份',1600,2,NULL,'active',NULL,NULL);
    INSERT INTO orders VALUES(9,'student','cancelled-order','2030-01-01',0,'cancelled','2026-11-12');
    INSERT INTO items VALUES(11,9,'冰柠檬茶','正常冰',600,1,'tea','removed','2026-11-12T10:00:00Z','2026-11-12T10:01:00Z');
  `)
  source.close()
  const database = await testDatabase()
  let db = await database.open()
  try {
    expect(await importSqlite(db, file)).toEqual({ sessions: 1, orders: 2, sold_out: 1, items: 2 })
    await db.end()
    db = await database.open()
    expect((await db.query('SELECT * FROM items')).rows[0]).toMatchObject({
      id: 10,
      order_id: 7,
      dish_id: 'chicken-rice',
      state: 'active',
      price: 1600,
      quantity: 2,
    })
    expect((await db.query('SELECT * FROM orders')).rows[0]).toMatchObject({
      id: 7,
      status: 'cooking',
      total: 3200,
      revision: 0,
    })
    expect((await db.query('SELECT * FROM items WHERE id = 11')).rows[0]).toMatchObject({
      state: 'removed',
      reported_at: '2026-11-12T10:00:00Z',
      resolved_at: '2026-11-12T10:01:00Z',
      dish_id: 'tea',
    })
    const next = await db.query(
      "INSERT INTO orders(student,submission,pickup_at,total,status,created_at) VALUES('student','second','2030-01-01',600,'waiting','2026-11-12') RETURNING id",
    )
    expect(next.rows[0].id).toBe(10)
    await expect(importSqlite(db, file)).rejects.toThrow('目标数据库已有数据')
    const check = new DatabaseSync(file, { readOnly: true })
    expect(check.prepare('SELECT COUNT(*) AS count FROM orders').get().count).toBe(2)
    check.close()
  } finally {
    await db.end()
    await database.dispose()
    rmSync(dir, { recursive: true })
  }
})
