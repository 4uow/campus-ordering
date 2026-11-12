import { expect, it } from 'vitest'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openDatabase } from '../server/db.js'

it('升级第二版 SQLite 并按菜名回填，重复启动保留原始订单及金额', () => {
  const dir = mkdtempSync(join(tmpdir(), 'campus-v2-upgrade-'))
  const file = join(dir, 'v2.sqlite')
  let db = new DatabaseSync(file)
  try {
    db.exec(`
      CREATE TABLE orders(id INTEGER PRIMARY KEY,student TEXT,submission TEXT,pickup_at TEXT,total INTEGER,status TEXT,created_at TEXT);
      CREATE TABLE items(id INTEGER PRIMARY KEY,order_id INTEGER REFERENCES orders(id),dish TEXT,variant TEXT,price INTEGER,quantity INTEGER);
      INSERT INTO orders VALUES(7,'student','submission','2030-01-01',3200,'cooking','2026-11-12');
      INSERT INTO items VALUES(10,7,'风味鸡肉饭','标准份',1600,2);
    `)
    for (let i = 0; i < 2; i++) {
      db.close()
      db = openDatabase(file)
      expect(db.prepare('SELECT * FROM items').get()).toMatchObject({
        id: 10,
        order_id: 7,
        dish_id: 'chicken-rice',
        state: 'active',
        price: 1600,
        quantity: 2,
      })
      expect(db.prepare('SELECT * FROM orders').get()).toMatchObject({
        id: 7,
        status: 'cooking',
        total: 3200,
        revision: 0,
      })
    }
  } finally {
    db.close()
    rmSync(dir, { recursive: true })
  }
})
