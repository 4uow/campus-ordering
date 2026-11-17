import { one, rows, transaction, lockResource } from './db.js'

export const numberOf = (id) => 'A' + String(id).padStart(3, '0')
function reject(status, message, details = {}) {
  throw Object.assign(new Error(message), { status, details })
}

export function shortageService(db, orderView) {
  async function impact(dishId, client = db) {
    const lines = (
      await rows(
        client,
        `
      SELECT o.id AS "orderId",o.status,o.pickup_at AS "pickupAt",i.id,i.variant,i.quantity
      FROM items i JOIN orders o ON o.id = i.order_id
      WHERE i.dish_id = $1 AND i.state = 'active' AND o.status IN ('waiting','cooking')
      ORDER BY o.id,i.id`,
        [dishId],
      )
    ).map((line) => ({ ...line, number: numberOf(line.orderId) }))
    return { lines, version: lines.map((line) => line.id + ':' + line.status).join(',') }
  }
  async function sellOut(dishId, version) {
    await transaction(db, async (client) => {
      await lockResource(client, 'dish:' + dishId)
      if (await one(client, 'SELECT 1 FROM sold_out WHERE dish_id = $1', [dishId])) return
      const current = await impact(dishId, client)
      if (current.version !== (version ?? ''))
        reject(409, '待出餐清单已更新，请核对后确认售罄。', { impact: current })
      await client.query('INSERT INTO sold_out VALUES($1)', [dishId])
    })
  }
  async function settle(client, order, cancelAll, now) {
    await lockResource(client, 'slot:' + order.pickup_at)
    await client.query(
      "UPDATE items SET state = 'removed',resolved_at = $1 WHERE order_id = $2 AND state = 'missing'",
      [now, order.id],
    )
    if (cancelAll)
      await client.query(
        "UPDATE items SET state = 'void',resolved_at = $1 WHERE order_id = $2 AND state = 'active'",
        [now, order.id],
      )
    const { count, total } = await one(
      client,
      "SELECT COUNT(*)::integer AS count,COALESCE(SUM(price * quantity),0)::integer AS total FROM items WHERE order_id = $1 AND state = 'active'",
      [order.id],
    )
    await client.query(
      "UPDATE orders SET total = $1,status = CASE WHEN $2::integer = 0 THEN 'cancelled' ELSE status END,revision = revision + 1 WHERE id = $3",
      [total, count, order.id],
    )
  }
  async function report(orderId, lineId, revision, from) {
    return transaction(db, async (client) => {
      const row = await one(client, 'SELECT * FROM orders WHERE id = $1 FOR UPDATE', [orderId])
      if (!row) reject(404, '未找到订单。')
      const order = await orderView(row, client)
      const line = order.items.find((item) => item.id === lineId)
      if (!line) reject(404, '订单中没有这道菜。')
      if (
        order.revision !== revision ||
        order.status !== from ||
        !['waiting', 'cooking'].includes(order.status) ||
        line.state !== 'active' ||
        !line.soldOut
      )
        reject(409, '餐品或订单状态已变化，请核对最新订单。', { order })
      const now = new Date().toISOString()
      await client.query("UPDATE items SET state = 'missing',reported_at = $1 WHERE id = $2", [
        now,
        lineId,
      ])
      if (order.items.some((item) => item.id !== lineId && item.state === 'active'))
        await client.query('UPDATE orders SET revision = revision + 1 WHERE id = $1', [orderId])
      else await settle(client, row, true, now)
      return orderView(await one(client, 'SELECT * FROM orders WHERE id = $1', [orderId]), client)
    })
  }
  async function decide(orderId, student, choice, revision) {
    return transaction(db, async (client) => {
      const row = await one(client, 'SELECT * FROM orders WHERE id = $1 AND student = $2 FOR UPDATE', [
        orderId,
        student,
      ])
      if (!row) reject(404, '未找到这笔订单。')
      const order = await orderView(row, client)
      if (!['keep', 'cancel'].includes(choice)) reject(422, '请选择保留剩余餐品或取消整单。')
      if (order.revision !== revision || !order.pendingShortage)
        reject(409, '订单已更新，请查看最新处理结果。', { order })
      await settle(client, row, choice === 'cancel', new Date().toISOString())
      return orderView(await one(client, 'SELECT * FROM orders WHERE id = $1', [orderId]), client)
    })
  }
  return { impact, sellOut, report, decide }
}
