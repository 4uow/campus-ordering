import express from 'express'
import { randomUUID } from 'node:crypto'
import { menu, pickupSlots } from './menu.js'

import { shortageService, numberOf } from './shortages.js'

const stages = ['waiting', 'cooking', 'ready', 'completed']
const submissionKey = /^[a-f0-9]{32}$/

export function createApp(db, { password, capacity = 12 }) {
  const app = express()
  app.disable('x-powered-by')
  app.use('/api', express.json({ limit: '32kb' }), (_req, res, next) => {
    res.set('Cache-Control', 'no-store')
    next()
  })

  function session(req, role) {
    const cookie = (req.headers.cookie || '').split('; ').find((part) => part.startsWith(role + '='))
    if (cookie)
      return db
        .prepare('SELECT * FROM sessions WHERE token = ? AND role = ?')
        .get(cookie.slice(role.length + 1), role)
  }

  function issueSession(req, res, role) {
    const existing = session(req, role)
    if (existing) return existing.public_id
    const token = randomUUID()
    const id = randomUUID()
    db.prepare('INSERT INTO sessions VALUES (?, ?, ?)').run(token, id, role)
    res.cookie(role, token, { httpOnly: true, sameSite: 'strict', path: '/' })
    return id
  }

  const countAt = db.prepare(
    "SELECT COUNT(*) AS count FROM orders WHERE pickup_at = ? AND status != 'cancelled'",
  )
  function currentMenu() {
    const soldOut = new Set(
      db
        .prepare('SELECT dish_id FROM sold_out')
        .all()
        .map((row) => row.dish_id),
    )
    const slots = pickupSlots()
    return {
      slots,
      dishes: menu.map((dish) => ({ ...dish, soldOut: soldOut.has(dish.id) })),
      pickupSlots: slots.map((at) => ({
        at,
        capacity,
        remaining: Math.max(0, capacity - countAt.get(at).count),
      })),
    }
  }
  app.get('/api/menu', (_req, res) => res.json(currentMenu()))
  app.post('/api/session/student', (req, res) => res.json({ id: issueSession(req, res, 'student') }))
  // v1 的演示身份使用 kitchen cookie；只有通过口令验证才会签发 staff cookie。
  app.get('/api/session/kitchen', (req, res) => res.json({ signedIn: Boolean(session(req, 'staff')) }))
  app.post('/api/session/kitchen', (req, res) => {
    if (req.body?.password !== password) return res.status(401).json({ message: '档口口令不正确。' })
    res.json({ id: issueSession(req, res, 'staff') })
  })
  app.delete('/api/session/kitchen', (req, res) => {
    const staff = session(req, 'staff')
    if (staff) db.prepare('DELETE FROM sessions WHERE token = ?').run(staff.token)
    res.clearCookie('staff', { path: '/' }).json({ signedIn: false })
  })

  function requireRole(role) {
    return (req, res, next) => {
      const current = session(req, role)
      if (!current) return res.status(403).json({ message: '请先进入学生点单或登录档口。' })
      res.locals.identity = current.public_id
      next()
    }
  }

  app.use('/api/orders', requireRole('student'))
  app.use('/api/kitchen', requireRole('staff'))
  app.get('/api/kitchen/menu', (_req, res) => res.json(currentMenu()))
  const shortages = shortageService(db, orderView)
  app.get('/api/kitchen/menu/:id/impact', (req, res) => res.json(shortages.impact(req.params.id)))
  app.post('/api/kitchen/orders/:id/shortage', (req, res) => {
    res.json(shortages.report(req.params.id, req.body?.lineId, req.body?.revision, req.body?.from))
  })
  app.post('/api/orders/:id/shortage', (req, res) => {
    res.json(shortages.decide(req.params.id, res.locals.identity, req.body?.choice, req.body?.revision))
  })
  app.patch('/api/kitchen/menu/:id', (req, res) => {
    const dish = menu.find((item) => item.id === req.params.id)
    if (!dish) return res.status(404).json({ message: '菜品不存在。' })
    const soldOut = req.body?.soldOut
    if (typeof soldOut !== 'boolean') return res.status(422).json({ message: '请选择菜品供应状态。' })
    if (soldOut) shortages.sellOut(dish.id, req.body.version)
    else db.prepare('DELETE FROM sold_out WHERE dish_id = ?').run(dish.id)
    res.json(currentMenu())
  })

  function orderView(row) {
    const items = db
      .prepare(
        `SELECT i.id, i.dish_id AS dishId, i.dish, i.variant, i.price, i.quantity, i.state,
            i.reported_at AS reportedAt, i.resolved_at AS resolvedAt, s.dish_id IS NOT NULL AS soldOut
          FROM items i LEFT JOIN sold_out s ON s.dish_id = i.dish_id WHERE order_id = ? ORDER BY i.id`,
      )
      .all(row.id)
      .map((line) => ({ ...line, soldOut: Boolean(line.soldOut) }))
    return {
      id: row.id,
      number: numberOf(row.id),
      pendingShortage: items.some((item) => item.state === 'missing'),
      revision: row.revision,
      status: row.status,
      pickupAt: row.pickup_at,
      createdAt: row.created_at,
      total: row.total,
      items,
    }
  }

  function submission(student, key) {
    return db.prepare('SELECT * FROM orders WHERE student = ? AND submission = ?').get(student, key)
  }

  app.get('/api/orders', (_req, res) => {
    const rows = db
      .prepare('SELECT * FROM orders WHERE student = ? ORDER BY id DESC')
      .all(res.locals.identity)
    res.json(rows.map(orderView))
  })
  app.get('/api/orders/submissions/:key', (req, res) => {
    const row = submission(res.locals.identity, req.params.key)
    res.json(row ? orderView(row) : null)
  })
  function studentOrder(id, student) {
    return db.prepare('SELECT * FROM orders WHERE id = ? AND student = ?').get(id, student)
  }
  app.get('/api/orders/:id', (req, res) => {
    const row = studentOrder(req.params.id, res.locals.identity)
    if (!row) return res.status(404).json({ message: '未找到这笔订单。' })
    res.json(orderView(row))
  })
  app.patch('/api/orders/:id/pickup', (req, res) => {
    const id = req.params.id
    const student = res.locals.identity
    db.prepare(
      "UPDATE orders SET status = 'completed' WHERE id = ? AND student = ? AND status = 'ready'",
    ).run(id, student)
    const row = studentOrder(id, student)
    if (!row) return res.status(404).json({ message: '未找到这笔订单。' })
    if (row.status !== 'completed')
      return res.status(409).json({ message: '请等档口出餐后再确认取餐。' })
    res.json(orderView(row))
  })

  app.post('/api/orders', (req, res) => {
    const { submissionId, pickupAt, items } = req.body || {}
    if (typeof submissionId !== 'string' || !submissionKey.test(submissionId))
      return res.status(400).json({ message: '提交编号无效。' })
    const student = res.locals.identity
    const previous = submission(student, submissionId)
    if (previous) return res.json(orderView(previous))
    if (!pickupSlots().includes(pickupAt))
      return res.status(422).json({ message: '所选时段已结束，请重新选择取餐时间。' })
    if (!Array.isArray(items) || !items.length || items.length > 100)
      return res.status(422).json({ message: '请检查购物车中的菜品。' })

    const lines = []
    for (const item of items) {
      const dish = menu.find((d) => d.id === item?.dishId)
      const variant = dish?.variants.find((v) => v.id === item.variantId)
      if (!variant || !Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 99) {
        return res.status(422).json({ message: '菜品、规格或数量无效。' })
      }
      lines.push({
        dishId: dish.id,
        dish: dish.name,
        variant: variant.name,
        price: dish.price + variant.extra,
        quantity: item.quantity,
      })
    }
    const total = lines.reduce((sum, line) => sum + line.price * line.quantity, 0)
    db.exec('BEGIN IMMEDIATE')
    let id
    try {
      const sold = db.prepare('SELECT 1 FROM sold_out WHERE dish_id = ?')
      const unavailable = items.find((item) => sold.get(item.dishId))
      if (unavailable || countAt.get(pickupAt).count >= capacity) {
        db.exec('ROLLBACK')
        const message = unavailable
          ? menu.find((dish) => dish.id === unavailable.dishId).name + '已售罄，请调整餐袋。'
          : '这个取餐时段刚刚约满，请重新选择。'
        return res.status(409).json({ message })
      }
      const result = db
        .prepare(
          'INSERT INTO orders(student, submission, pickup_at, total, status, created_at) VALUES (?, ?, ?, ?, ?, ?)',
        )
        .run(student, submissionId, pickupAt, total, 'waiting', new Date().toISOString())
      id = result.lastInsertRowid
      const insert = db.prepare(
        'INSERT INTO items(order_id, dish_id, dish, variant, price, quantity) VALUES (?, ?, ?, ?, ?, ?)',
      )
      for (const line of lines)
        insert.run(id, line.dishId, line.dish, line.variant, line.price, line.quantity)
      db.exec('COMMIT')
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
    res.status(201).json(orderView(db.prepare('SELECT * FROM orders WHERE id = ?').get(id)))
  })

  app.get('/api/kitchen/orders', (_req, res) =>
    res.json(db.prepare('SELECT * FROM orders ORDER BY id').all().map(orderView)),
  )
  app.patch('/api/kitchen/orders/:id', (req, res) => {
    const status = req.body?.from
    const next = stages[stages.indexOf(status) + 1]
    if (!stages.includes(status) || !next) return res.status(422).json({ message: '订单无法继续推进。' })
    const result = db
      .prepare(
        `UPDATE orders SET status = ? WHERE id = ? AND status = ? AND revision = ?
                AND NOT EXISTS (SELECT 1 FROM items WHERE order_id = orders.id AND state = 'missing')`,
      )
      .run(next, req.params.id, status, req.body.revision ?? 0)
    if (!result.changes) {
      const row = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id)
      return res
        .status(409)
        .json({ message: '订单状态已变化，请查看最新订单。', order: row && orderView(row) })
    }
    res.json(orderView(db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id)))
  })
  app.use('/api', (_req, res) => res.status(404).json({ message: '接口不存在。' }))
  app.use((error, _req, res, next) => {
    if (res.headersSent) return next(error)
    if (error.status === 400) return res.status(400).json({ message: '请求格式无效。' })
    if (error.details) return res.status(error.status).json({ message: error.message, ...error.details })
    console.error(error)
    res.status(500).json({ message: '服务暂时不可用，请稍后重试。' })
  })
  return app
}
