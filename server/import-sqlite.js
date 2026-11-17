import { DatabaseSync } from 'node:sqlite'
import { menu } from './menu.js'
import { one, transaction } from './db.js'

// 只在迁移时读取旧文件，应用正常运行使用 PostgreSQL。
export async function importSqlite(pool, filename) {
  const source = new DatabaseSync(filename, { readOnly: true })
  try {
    const tables = ['sessions', 'orders', 'sold_out', 'items']
    const snapshot = Object.fromEntries(
      tables.map((table) => [table, source.prepare('SELECT * FROM ' + table).all()]),
    )
    return await transaction(pool, async (client) => {
      await client.query('LOCK TABLE sessions,orders,sold_out,items IN ACCESS EXCLUSIVE MODE')
      const existing = await one(
        client,
        'SELECT (SELECT COUNT(*) FROM orders) + (SELECT COUNT(*) FROM items) + (SELECT COUNT(*) FROM sessions) + (SELECT COUNT(*) FROM sold_out) AS count',
      )
      if (Number(existing.count))
        throw new Error('目标数据库已有数据，迁移要求空数据库，避免覆盖现有记录。')
      for (const row of snapshot.sessions)
        await client.query('INSERT INTO sessions VALUES($1,$2,$3)', [row.token, row.public_id, row.role])
      for (const row of snapshot.orders)
        await client.query(
          `INSERT INTO orders(id,student,submission,pickup_at,total,status,created_at,revision)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,
          [
            row.id,
            row.student,
            row.submission,
            row.pickup_at,
            row.total,
            row.status,
            row.created_at,
            row.revision ?? 0,
          ],
        )
      for (const row of snapshot.sold_out)
        await client.query('INSERT INTO sold_out VALUES($1)', [row.dish_id])
      for (const row of snapshot.items)
        await client.query(
          `INSERT INTO items(id,order_id,dish_id,dish,variant,price,quantity,state,reported_at,resolved_at)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
          [
            row.id,
            row.order_id,
            row.dish_id ?? menu.find((dish) => dish.name === row.dish)?.id ?? null,
            row.dish,
            row.variant,
            row.price,
            row.quantity,
            row.state ?? 'active',
            row.reported_at ?? null,
            row.resolved_at ?? null,
          ],
        )
      for (const table of ['orders', 'items'])
        await client.query(
          `SELECT setval(pg_get_serial_sequence('${table}','id'),COALESCE(MAX(id),1),MAX(id) IS NOT NULL) FROM ${table}`,
        )
      return Object.fromEntries(tables.map((table) => [table, snapshot[table].length]))
    })
  } finally {
    source.close()
  }
}
