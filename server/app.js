import express from 'express'
import { randomUUID } from 'node:crypto'
import { menu, pickupSlots } from './menu.js'
import { one, rows, transaction, lockResource } from './db.js'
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
  async function session(req, role) {
    const cookie = (req.headers.cookie || '').split('; ').find((part) => part.startsWith(role + '='))
    if (cookie)
      return one(db, 'SELECT * FROM sessions WHERE token = $1 AND role = $2', [
        cookie.slice(role.length + 1),
        role,
      ])
  }
  async function issueSession(req, res, role) {
    const existing = await session(req, role)
    if (existing) return existing.public_id
    const token = randomUUID()
    const id = randomUUID()
    await db.query('INSERT INTO sessions VALUES ($1, $2, $3)', [token, id, role])
    res.cookie(role, token, { httpOnly: true, sameSite: 'strict', path: '/' })
    return id
  }
  async function currentMenu() {
    const soldOut = new Set((await rows(db, 'SELECT dish_id FROM sold_out')).map((row) => row.dish_id))
    const slots = pickupSlots()
    const booked = await rows(
      db,
      `SELECT pickup_at, COUNT(*)::integer AS count FROM orders
      WHERE pickup_at = ANY($1::text[]) AND status != 'cancelled' GROUP BY pickup_at`,
      [slots],
    )
    return {
      slots,
      dishes: menu.map((dish) => ({ ...dish, soldOut: soldOut.has(dish.id) })),
      pickupSlots: slots.map((at) => ({
        at,
        capacity,
        remaining: Math.max(0, capacity - (booked.find((row) => row.pickup_at === at)?.count || 0)),
      })),
    }
  }
  app.get('/api/menu', async (_req, res) => res.json(await currentMenu()))
  app.post('/api/session/student', async (req, res) =>
    res.json({ id: await issueSession(req, res, 'student') }),
  )
  app.get('/api/session/kitchen', async (req, res) =>
    res.json({ signedIn: Boolean(await session(req, 'staff')) }),
  )
  app.post('/api/session/kitchen', async (req, res) => {
    if (req.body?.password !== password) return res.status(401).json({ message: '档口口令不正确。' })
    res.json({ id: await issueSession(req, res, 'staff') })
  })
  app.delete('/api/session/kitchen', async (req, res) => {
    const staff = await session(req, 'staff')
    if (staff) await db.query('DELETE FROM sessions WHERE token = $1', [staff.token])
    res.clearCookie('staff', { path: '/' }).json({ signedIn: false })
  })
  function requireRole(role) {
    return async (req, res, next) => {
      const current = await session(req, role)
      if (!current) return res.status(403).json({ message: '请先进入学生点单或登录档口。' })
      res.locals.identity = current.public_id
      next()
    }
  }
  app.use('/api/orders', requireRole('student'))
  app.use('/api/kitchen', requireRole('staff'))

  async function orderView(row, client = db) {
    // 单次查询读取订单和明细，轮询时不会拼出两个时间点的数据。
    const current = await one(
      client,
      `
      SELECT o.*, (
        SELECT COALESCE(json_agg(json_build_object(
          'id',i.id,'dishId',i.dish_id,'dish',i.dish,'variant',i.variant,
          'price',i.price,'quantity',i.quantity,'state',i.state,
          'reportedAt',i.reported_at,'resolvedAt',i.resolved_at,
          'soldOut',s.dish_id IS NOT NULL
        ) ORDER BY i.id),'[]'::json)
        FROM items i LEFT JOIN sold_out s ON s.dish_id = i.dish_id WHERE i.order_id = o.id
      ) AS items FROM orders o WHERE o.id = $1`,
      [row.id],
    )
    return {
      id: current.id,
      number: numberOf(current.id),
      pendingShortage: current.items.some((item) => item.state === 'missing'),
      revision: current.revision,
      status: current.status,
      pickupAt: current.pickup_at,
      createdAt: current.created_at,
      total: current.total,
      items: current.items,
    }
  }
  const shortages = shortageService(db, orderView)
  app.get('/api/kitchen/menu', async (_req, res) => res.json(await currentMenu()))
  app.get('/api/kitchen/menu/:id/impact', async (req, res) =>
    res.json(await shortages.impact(req.params.id)),
  )
  app.post('/api/kitchen/orders/:id/shortage', async (req, res) => {
    res.json(await shortages.report(req.params.id, req.body?.lineId, req.body?.revision, req.body?.from))
  })
  app.post('/api/orders/:id/shortage', async (req, res) => {
    res.json(
      await shortages.decide(req.params.id, res.locals.identity, req.body?.choice, req.body?.revision),
    )
  })
  app.patch('/api/kitchen/menu/:id', async (req, res) => {
    const dish = menu.find((item) => item.id === req.params.id)
    if (!dish) return res.status(404).json({ message: '菜品不存在。' })
    const soldOut = req.body?.soldOut
    if (typeof soldOut !== 'boolean') return res.status(422).json({ message: '请选择菜品供应状态。' })
    if (soldOut) await shortages.sellOut(dish.id, req.body.version)
    else
      await transaction(db, async (client) => {
        await lockResource(client, 'dish:' + dish.id)
        await client.query('DELETE FROM sold_out WHERE dish_id = $1', [dish.id])
      })
    res.json(await currentMenu())
  })
  const submission = (client, student, key) =>
    one(client, 'SELECT * FROM orders WHERE student = $1 AND submission = $2', [student, key])
  const studentOrder = (id, student) =>
    one(db, 'SELECT * FROM orders WHERE id = $1 AND student = $2', [id, student])
  app.get('/api/orders', async (_req, res) => {
    const orders = await rows(db, 'SELECT * FROM orders WHERE student = $1 ORDER BY id DESC', [
      res.locals.identity,
    ])
    res.json(await Promise.all(orders.map((row) => orderView(row))))
  })
  app.get('/api/orders/submissions/:key', async (req, res) => {
    const row = await submission(db, res.locals.identity, req.params.key)
    res.json(row ? await orderView(row) : null)
  })
  app.get('/api/orders/:id', async (req, res) => {
    const row = await studentOrder(req.params.id, res.locals.identity)
    if (!row) return res.status(404).json({ message: '未找到这笔订单。' })
    res.json(await orderView(row))
  })
  app.patch('/api/orders/:id/pickup', async (req, res) => {
    await db.query(
      "UPDATE orders SET status = 'completed' WHERE id = $1 AND student = $2 AND status = 'ready'",
      [req.params.id, res.locals.identity],
    )
    const row = await studentOrder(req.params.id, res.locals.identity)
    if (!row) return res.status(404).json({ message: '未找到这笔订单。' })
    if (row.status !== 'completed')
      return res.status(409).json({ message: '请等档口出餐后再确认取餐。' })
    res.json(await orderView(row))
  })
  app.post('/api/orders', async (req, res) => {
    const { submissionId, pickupAt, items } = req.body || {}
    if (typeof submissionId !== 'string' || !submissionKey.test(submissionId))
      return res.status(400).json({ message: '提交编号无效。' })
    const student = res.locals.identity
    const previous = await submission(db, student, submissionId)
    if (previous) return res.json(await orderView(previous))
    if (!pickupSlots().includes(pickupAt))
      return res.status(422).json({ message: '所选时段已结束，请重新选择取餐时间。' })
    if (!Array.isArray(items) || !items.length || items.length > 100)
      return res.status(422).json({ message: '请检查购物车中的菜品。' })
    const lines = []
    for (const item of items) {
      const dish = menu.find((d) => d.id === item?.dishId)
      const variant = dish?.variants.find((v) => v.id === item.variantId)
      if (!variant || !Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 99)
        return res.status(422).json({ message: '菜品、规格或数量无效。' })
      lines.push({
        dishId: dish.id,
        dish: dish.name,
        variant: variant.name,
        price: dish.price + variant.extra,
        quantity: item.quantity,
      })
    }
    const result = await transaction(db, async (client) => {
      // 相同提交串行确认，避免首次响应丢失后的并发重试生成两单。
      await lockResource(client, 'submission:' + student + ':' + submissionId)
      const accepted = await submission(client, student, submissionId)
      if (accepted) return { status: 200, order: await orderView(accepted, client) }
      // 固定加锁顺序；售罄操作与新单共用菜品锁，不会穿插写入。
      for (const id of [...new Set(lines.map((line) => line.dishId))].sort())
        await lockResource(client, 'dish:' + id, true)
      await lockResource(client, 'slot:' + pickupAt)
      const sold = await one(client, 'SELECT dish_id FROM sold_out WHERE dish_id = ANY($1::text[])', [
        lines.map((line) => line.dishId),
      ])
      const booked = await one(
        client,
        "SELECT COUNT(*)::integer AS count FROM orders WHERE pickup_at = $1 AND status != 'cancelled'",
        [pickupAt],
      )
      if (sold || booked.count >= capacity) {
        return {
          status: 409,
          message: sold
            ? menu.find((dish) => dish.id === sold.dish_id).name + '已售罄，请调整餐袋。'
            : '这个取餐时段刚刚约满，请重新选择。',
        }
      }
      const total = lines.reduce((sum, line) => sum + line.price * line.quantity, 0)
      const order = await one(
        client,
        `INSERT INTO orders(student,submission,pickup_at,total,status,created_at)
        VALUES($1,$2,$3,$4,'waiting',$5) RETURNING *`,
        [student, submissionId, pickupAt, total, new Date().toISOString()],
      )
      for (const line of lines) {
        await client.query(
          'INSERT INTO items(order_id,dish_id,dish,variant,price,quantity) VALUES($1,$2,$3,$4,$5,$6)',
          [order.id, line.dishId, line.dish, line.variant, line.price, line.quantity],
        )
      }
      return { status: 201, order: await orderView(order, client) }
    })
    res.status(result.status).json(result.order || { message: result.message })
  })
  app.get('/api/kitchen/orders', async (_req, res) => {
    const orders = await rows(db, 'SELECT * FROM orders ORDER BY id')
    res.json(await Promise.all(orders.map((row) => orderView(row))))
  })
  app.patch('/api/kitchen/orders/:id', async (req, res) => {
    const status = req.body?.from
    const next = stages[stages.indexOf(status) + 1]
    if (!stages.includes(status) || !next) return res.status(422).json({ message: '订单无法继续推进。' })
    const result = await transaction(db, async (client) => {
      const row = await one(client, 'SELECT * FROM orders WHERE id = $1 FOR UPDATE', [req.params.id])
      const order = row && (await orderView(row, client))
      if (
        !order ||
        order.status !== status ||
        order.revision !== (req.body.revision ?? 0) ||
        order.pendingShortage
      )
        return { status: 409, message: '订单状态已变化，请查看最新订单。', order }
      const updated = await one(client, 'UPDATE orders SET status = $1 WHERE id = $2 RETURNING *', [
        next,
        row.id,
      ])
      return { status: 200, order: await orderView(updated, client) }
    })
    res
      .status(result.status)
      .json(result.status === 200 ? result.order : { message: result.message, order: result.order })
  })
  app.use('/api', (_req, res) => res.status(404).json({ message: '接口不存在。' }))
  app.use((error, _req, res, next) => {
    if (res.headersSent) return next(error)
    if (error.status === 400 || error.code === '22P02')
      return res.status(400).json({ message: '请求格式无效。' })
    if (error.details) return res.status(error.status).json({ message: error.message, ...error.details })
    console.error(error)
    res.status(500).json({ message: '服务暂时不可用，请稍后重试。' })
  })
  return app
}
