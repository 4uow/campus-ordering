import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'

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
  return db
}
