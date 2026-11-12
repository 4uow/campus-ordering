import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'

import { menu } from './menu.js'

export function transaction(db, work) {
  db.exec('BEGIN IMMEDIATE')
  try {
    const result = work()
    db.exec('COMMIT')
    return result
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

export function openDatabase(filename) {
  if (filename !== ':memory:') mkdirSync(dirname(filename), { recursive: true })
  const db = new DatabaseSync(filename)
  db.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY, public_id TEXT NOT NULL UNIQUE, role TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY, student TEXT NOT NULL, submission TEXT NOT NULL,
      pickup_at TEXT NOT NULL, total INTEGER NOT NULL, status TEXT NOT NULL,
      created_at TEXT NOT NULL, UNIQUE(student, submission)
    );
    CREATE INDEX IF NOT EXISTS order_pickup_time ON orders(pickup_at);
    CREATE TABLE IF NOT EXISTS sold_out (dish_id TEXT PRIMARY KEY);
    CREATE TABLE IF NOT EXISTS items (
      id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL REFERENCES orders(id),
      dish TEXT NOT NULL, variant TEXT NOT NULL, price INTEGER NOT NULL, quantity INTEGER NOT NULL
    );
  `)
  if (db.prepare('PRAGMA user_version').get().user_version < 3) {
    transaction(db, () => {
      db.exec(`
        ALTER TABLE orders ADD COLUMN revision INTEGER NOT NULL DEFAULT 0;
        ALTER TABLE items ADD COLUMN dish_id TEXT;
        ALTER TABLE items ADD COLUMN state TEXT NOT NULL DEFAULT 'active';
        ALTER TABLE items ADD COLUMN reported_at TEXT;
        ALTER TABLE items ADD COLUMN resolved_at TEXT;
        CREATE INDEX items_by_order ON items(order_id);
        CREATE INDEX items_by_dish ON items(dish_id, state);
      `)
      const backfill = db.prepare('UPDATE items SET dish_id = ? WHERE dish = ?')
      for (const dish of menu) backfill.run(dish.id, dish.name)
      db.exec('PRAGMA user_version = 3')
    })
  }
  return db
}
