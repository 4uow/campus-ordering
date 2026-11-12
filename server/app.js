import express from 'express'
import { randomUUID } from 'node:crypto'
import { menu, pickupSlots } from './menu.js'

const stages = ['waiting', 'cooking', 'ready', 'completed']
const submissionKey = /^[a-f0-9]{32}$/

export function createApp(db) {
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

  app.get('/api/menu', (_req, res) => res.json({ dishes: menu, slots: pickupSlots() }))
  app.post('/api/session/student', (req, res) => res.json({ id: issueSession(req, res, 'student') }))
  app.post('/api/session/kitchen', (req, res) => res.json({ id: issueSession(req, res, 'kitchen') }))

  function requireRole(role) {
    return (req, res, next) => {
      const current = session(req, role)
      if (!current) return res.status(403).json({ message: '请从首页进入对应的演示身份。' })
      res.locals.identity = current.public_id
      next()
    }
  }

  app.use('/api/orders', requireRole('student'))
  app.use('/api/kitchen', requireRole('kitchen'))

  function orderView(row) {
    const items = db
      .prepare('SELECT dish, variant, price, quantity FROM items WHERE order_id = ? ORDER BY id')
      .all(row.id)
    return {
      id: row.id,
      number: 'A' + String(row.id).padStart(3, '0'),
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
    db.prepare("UPDATE orders SET status = 'completed' WHERE id = ? AND student = ? AND status = 'ready'").run(id, student)
    const row = studentOrder(id, student)
    if (!row) return res.status(404).json({ message: '未找到这笔订单。' })
    if (row.status !== 'completed') return res.status(409).json({ message: '请等档口出餐后再确认取餐。' })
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
        dish: dish.name,
        variant: variant.name,
        price: dish.price + variant.extra,
        quantity: item.quantity,
      })
    }
    const total = lines.reduce((sum, line) => sum + line.price * line.quantity, 0)
    db.exec('BEGIN')
    let id
    try {
      const result = db
        .prepare(
          'INSERT INTO orders(student, submission, pickup_at, total, status, created_at) VALUES (?, ?, ?, ?, ?, ?)',
        )
        .run(student, submissionId, pickupAt, total, 'waiting', new Date().toISOString())
      id = result.lastInsertRowid
      const insert = db.prepare(
        'INSERT INTO items(order_id, dish, variant, price, quantity) VALUES (?, ?, ?, ?, ?)',
      )
      for (const line of lines) insert.run(id, line.dish, line.variant, line.price, line.quantity)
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
      .prepare('UPDATE orders SET status = ? WHERE id = ? AND status = ?')
      .run(next, req.params.id, status)
    if (!result.changes) return res.status(409).json({ message: '订单状态已变化，已为你刷新看板。' })
    res.json(orderView(db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id)))
  })
  app.use('/api', (_req, res) => res.status(404).json({ message: '接口不存在。' }))
  app.use((error, _req, res, next) => {
    if (res.headersSent) return next(error)
    if (error.status === 400) return res.status(400).json({ message: '请求格式无效。' })
    console.error(error)
    res.status(500).json({ message: '服务暂时不可用，请稍后重试。' })
  })
  return app
}
