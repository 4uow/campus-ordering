import { transaction } from './db.js'

export const numberOf = (id) => 'A' + String(id).padStart(3, '0')

function reject(status, message, details = {}) {
  throw Object.assign(new Error(message), { status, details })
}

export function shortageService(db, orderView) {
  const getOrder = (id) => db.prepare('SELECT * FROM orders WHERE id = ?').get(id)
  function impact(dishId) {
    const lines = db
      .prepare(
        `
      SELECT o.id AS orderId, o.status, o.pickup_at AS pickupAt, i.id, i.variant, i.quantity
      FROM items i JOIN orders o ON o.id = i.order_id
      WHERE i.dish_id = ? AND i.state = 'active' AND o.status IN ('waiting','cooking')
      ORDER BY o.id, i.id
    `,
      )
      .all(dishId)
      .map((line) => ({ ...line, number: numberOf(line.orderId) }))
    return { lines, version: lines.map((line) => line.id + ':' + line.status).join(',') }
  }

  function sellOut(dishId, version) {
    transaction(db, () => {
      if (db.prepare('SELECT 1 FROM sold_out WHERE dish_id = ?').get(dishId)) return
      const current = impact(dishId)
      if (current.version !== (version ?? '')) {
        reject(409, '待出餐清单已更新，请核对后确认售罄。', { impact: current })
      }
      db.prepare('INSERT INTO sold_out VALUES (?)').run(dishId)
    })
  }

  // 缺货行与整单取消的其余餐品分开记录，保留原菜品和价款。
  function settle(orderId, cancelAll, now) {
    db.prepare(
      "UPDATE items SET state = 'removed', resolved_at = ? WHERE order_id = ? AND state = 'missing'",
    ).run(now, orderId)
    if (cancelAll)
      db.prepare(
        "UPDATE items SET state = 'void', resolved_at = ? WHERE order_id = ? AND state = 'active'",
      ).run(now, orderId)
    const { count, total } = db
      .prepare(
        "SELECT COUNT(*) AS count, COALESCE(SUM(price * quantity),0) AS total FROM items WHERE order_id = ? AND state = 'active'",
      )
      .get(orderId)
    db.prepare(
      "UPDATE orders SET total = ?, status = CASE WHEN ? = 0 THEN 'cancelled' ELSE status END, revision = revision + 1 WHERE id = ?",
    ).run(total, count, orderId)
  }

  function report(orderId, lineId, revision, from) {
    return transaction(db, () => {
      const row = getOrder(orderId)
      if (!row) reject(404, '未找到订单。')
      const order = orderView(row)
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
      db.prepare("UPDATE items SET state = 'missing', reported_at = ? WHERE id = ?").run(now, lineId)
      if (order.items.some((item) => item.id !== lineId && item.state === 'active')) {
        db.prepare('UPDATE orders SET revision = revision + 1 WHERE id = ?').run(orderId)
      } else {
        settle(orderId, true, now)
      }
      return orderView(getOrder(orderId))
    })
  }

  function decide(orderId, student, choice, revision) {
    return transaction(db, () => {
      const row = getOrder(orderId)
      if (!row || row.student !== student) reject(404, '未找到这笔订单。')
      const order = orderView(row)
      if (!['keep', 'cancel'].includes(choice)) reject(422, '请选择保留剩余餐品或取消整单。')
      if (order.revision !== revision || !order.pendingShortage)
        reject(409, '订单已更新，请查看最新处理结果。', { order })
      settle(orderId, choice === 'cancel', new Date().toISOString())
      return orderView(getOrder(orderId))
    })
  }

  return { impact, sellOut, report, decide }
}
