import { afterEach, beforeEach, expect, it } from 'vitest'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { testDatabase } from './database.js'
import { createApp } from '../server/app.js'
import { pickupSlots } from '../server/menu.js'

let database, db, server, base, student, kitchen
async function start() {
  db = await database.open()
  server = createApp(db, { password: 'test-staff-key', capacity: 2 }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  base = 'http://127.0.0.1:' + server.address().port + '/api'
}
async function stop() {
  server.closeAllConnections()
  await new Promise((resolve) => server.close(resolve))
  await db.end()
}
function request(path, method = 'GET', cookie = '', body) {
  return fetch(base + path, {
    method,
    headers: { cookie, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}
async function identity(role) {
  const res = await request(
    '/session/' + role,
    'POST',
    '',
    role === 'kitchen' ? { password: 'test-staff-key' } : undefined,
  )
  return res.headers.get('set-cookie').split(';')[0]
}
function draft() {
  return {
    submissionId: randomBytes(16).toString('hex'),
    pickupAt: pickupSlots()[1],
    items: [
      { dishId: 'bibimbap', variantId: 'regular', quantity: 2 },
      { dishId: 'bibimbap', variantId: 'large', quantity: 1 },
    ],
  }
}
beforeEach(async () => {
  database = await testDatabase()
  await start()
  student = await identity('student')
  kitchen = await identity('kitchen')
})
afterEach(async () => {
  await stop()
  await database.dispose()
})

it('响应丢失后可查询、重试，重启后仍是同一笔订单', async () => {
  const body = draft()
  await request('/orders', 'POST', student, body)
  await stop()
  await start()
  const retry = await request('/orders', 'POST', student, body)
  expect(retry.status).toBe(200)
  const original = await retry.json()
  expect(original.total).toBe(5700)
  expect(original.items).toHaveLength(2)
  const found = await request('/orders/submissions/' + body.submissionId, 'GET', student)
  expect(await found.json()).toEqual(original)
  expect(await (await request('/kitchen/orders', 'GET', kitchen)).json()).toHaveLength(1)
  const result = await request('/kitchen/orders/' + original.id, 'PATCH', kitchen, { from: 'waiting' })
  expect((await result.json()).status).toBe('cooking')
})

it('两个档口窗口同时接单只前进一步，直到学生看到已取餐', async () => {
  const order = await (await request('/orders', 'POST', student, draft())).json()
  const path = '/kitchen/orders/' + order.id
  const advance = (from) => request(path, 'PATCH', kitchen, { from })
  const responses = await Promise.all([advance('waiting'), advance('waiting')])
  expect(responses.map((res) => res.status).sort()).toEqual([200, 409])
  expect((await (await advance('cooking')).json()).status).toBe('ready')
  expect((await (await advance('ready')).json()).status).toBe('completed')
  expect((await advance('completed')).status).toBe(422)
  const studentView = await request('/orders/' + order.id, 'GET', student)
  expect((await studentView.json()).status).toBe('completed')
})

it('学生只能确认自己已出餐的订单，重复确认返回已完成', async () => {
  const order = await (await request('/orders', 'POST', student, draft())).json()
  const pickup = (cookie) => request('/orders/' + order.id + '/pickup', 'PATCH', cookie)
  const advance = (from) => request('/kitchen/orders/' + order.id, 'PATCH', kitchen, { from })
  expect((await pickup(student)).status).toBe(409)
  await advance('waiting')
  expect((await pickup(student)).status).toBe(409)
  await advance('cooking')
  expect((await pickup(await identity('student'))).status).toBe(404)
  expect((await (await pickup(student)).json()).status).toBe('completed')
  expect((await pickup(student)).status).toBe(200)
  expect((await advance('ready')).status).toBe(409)
  const board = await (await request('/kitchen/orders', 'GET', kitchen)).json()
  expect(board[0].status).toBe('completed')
})

it('学生只能读取自己下的单，档口接口检查身份', async () => {
  const order = await (await request('/orders', 'POST', student, draft())).json()
  const stranger = await identity('student')
  expect((await request('/orders/' + order.id, 'GET', stranger)).status).toBe(404)
  expect(await (await request('/orders', 'GET', stranger)).json()).toEqual([])
  expect((await request('/kitchen/orders', 'GET', student)).status).toBe(403)
  expect(
    (await request('/kitchen/orders/' + order.id, 'PATCH', student, { from: 'waiting' })).status,
  ).toBe(403)
})

it('拒绝过期时段、未知规格和无效数量，保留现有数据', async () => {
  const body = draft()
  expect((await request('/orders', 'POST', student, { ...body, pickupAt: '2000-01-01' })).status).toBe(
    422,
  )
  body.items[0].variantId = 'free'
  expect((await request('/orders', 'POST', student, body)).status).toBe(422)
  body.items[0].variantId = 'regular'
  body.items[0].quantity = -1
  expect((await request('/orders', 'POST', student, body)).status).toBe(422)
  expect(await (await request('/orders', 'GET', student)).json()).toEqual([])
})

it('员工入口拒绝空口令、错误口令和旧演示会话，退出立即失效', async () => {
  await db.query('INSERT INTO sessions VALUES($1,$2,$3)', ['v1-token', 'old-id', 'kitchen'])
  expect((await request('/session/kitchen', 'POST')).status).toBe(401)
  expect((await request('/session/kitchen', 'POST', '', { password: 'wrong' })).status).toBe(401)
  expect((await request('/kitchen/menu', 'GET', 'kitchen=v1-token')).status).toBe(403)
  expect((await request('/kitchen/menu/tea', 'PATCH', student, { soldOut: true })).status).toBe(403)
  expect(await (await request('/session/kitchen', 'GET', kitchen)).json()).toEqual({ signedIn: true })
  await request('/session/kitchen', 'DELETE', kitchen)
  expect((await request('/kitchen/orders', 'GET', kitchen)).status).toBe(403)
})

it('旧餐袋不能下单已售罄餐品，恢复供应后可下单；已成功提交的原单仍可找回', async () => {
  const accepted = draft()
  await request('/orders', 'POST', student, accepted)
  const changeSupply = (soldOut) => request('/kitchen/menu/bibimbap', 'PATCH', kitchen, { soldOut })
  const preview = await (await request('/kitchen/menu/bibimbap/impact', 'GET', kitchen)).json()
  await request('/kitchen/menu/bibimbap', 'PATCH', kitchen, { soldOut: true, version: preview.version })
  await stop()
  await start()
  const menu = await (await request('/menu')).json()
  expect(menu.dishes.find((dish) => dish.id === 'bibimbap').soldOut).toBe(true)
  expect((await request('/orders', 'POST', student, draft())).status).toBe(409)
  expect((await request('/orders', 'POST', student, accepted)).status).toBe(200)
  await changeSupply(false)
  expect((await request('/orders', 'POST', student, draft())).status).toBe(201)
})

it('两个学生同时抢最后一个时段名额，满额后可改约其他时段', async () => {
  const existing = draft()
  await request('/orders', 'POST', student, existing)
  const other = await identity('student')
  const first = draft()
  const second = draft()
  first.pickupAt = second.pickupAt = existing.pickupAt
  const responses = await Promise.all([
    request('/orders', 'POST', student, first),
    request('/orders', 'POST', other, second),
  ])
  expect(responses.map((r) => r.status).sort()).toEqual([201, 409])
  const { pickupSlots: slots } = await (await request('/menu')).json()
  expect(slots.find((slot) => slot.at === existing.pickupAt).remaining).toBe(0)
  const retry = draft()
  retry.pickupAt = slots.find((slot) => slot.remaining > 0).at
  expect((await request('/orders', 'POST', student, retry)).status).toBe(201)
  expect((await request('/orders', 'POST', student, existing)).status).toBe(200)
})

const chicken = { dishId: 'chicken-rice', variantId: 'regular', quantity: 1 }
const tea = { dishId: 'tea', variantId: 'normal', quantity: 1 }
async function place(items) {
  const response = await request('/orders', 'POST', student, { ...draft(), items })
  expect(response.status).toBe(201)
  return response.json()
}
const preview = async (id) => (await request('/kitchen/menu/' + id + '/impact', 'GET', kitchen)).json()
const mark = (id, version) =>
  request('/kitchen/menu/' + id, 'PATCH', kitchen, { soldOut: true, version })
const notify = (order, line) =>
  request('/kitchen/orders/' + order.id + '/shortage', 'POST', kitchen, {
    lineId: line.id,
    revision: order.revision,
    from: order.status,
  })
const decide = (order, choice, cookie = student) =>
  request('/orders/' + order.id + '/shortage', 'POST', cookie, { choice, revision: order.revision })
const advance = (order, from) =>
  request('/kitchen/orders/' + order.id, 'PATCH', kitchen, { from, revision: order.revision })
async function slotsLeft(at) {
  const { pickupSlots } = await (await request('/menu')).json()
  return pickupSlots.find((slot) => slot.at === at).remaining
}

it('确认售罄时核对最新清单，原订单仍可出餐，已出餐订单不再列入清单', async () => {
  const first = await place([chicken, tea])
  const seen = await preview(chicken.dishId)
  const second = await place([{ ...chicken, quantity: 2 }])
  const conflict = await mark(chicken.dishId, seen.version)
  expect(conflict.status).toBe(409)
  const { impact } = await conflict.json()
  expect(impact.lines.map((line) => [line.number, line.variant, line.quantity])).toEqual([
    [first.number, '标准份', 1],
    [second.number, '标准份', 2],
  ])
  expect((await mark(chicken.dishId, impact.version)).status).toBe(200)
  expect((await advance(first, 'waiting')).status).toBe(200)
  expect((await advance(first, 'cooking')).status).toBe(200)
  expect((await preview(chicken.dishId)).lines.map((line) => line.number)).toEqual([second.number])
  expect((await notify(first, first.items[0])).status).toBe(409)
})

it('学生只处理自己的通知，重启后可保留剩余餐品，重复确认不会再次扣减', async () => {
  const order = await place([chicken, tea])
  const other = await place([chicken])
  await mark(chicken.dishId, (await preview(chicken.dishId)).version)
  const notice = await (await notify(order, order.items[0])).json()
  expect(notice.pendingShortage).toBe(true)
  expect(notice.total).toBe(2200)
  expect((await advance(notice, 'waiting')).status).toBe(409)
  expect((await notify(order, order.items[0])).status).toBe(409)
  expect((await decide(notice, 'cancel', await identity('student'))).status).toBe(404)
  expect(
    (
      await request('/kitchen/orders/' + other.id + '/shortage', 'POST', student, {
        lineId: other.items[0].id,
        revision: 0,
      })
    ).status,
  ).toBe(403)
  await stop()
  await start()
  const kept = await (await decide(notice, 'keep')).json()
  expect(kept).toMatchObject({
    number: order.number,
    status: 'waiting',
    pickupAt: order.pickupAt,
    total: 600,
    pendingShortage: false,
  })
  expect(kept.items[0]).toMatchObject({ dish: '风味鸡肉饭', price: 1600, quantity: 1, state: 'removed' })
  expect(kept.items[1].state).toBe('active')
  const replay = await decide(notice, 'cancel')
  expect(replay.status).toBe(409)
  expect((await replay.json()).order.total).toBe(600)
  expect((await advance(kept, 'waiting')).status).toBe(200)
  expect(await slotsLeft(order.pickupAt)).toBe(0)
  expect((await advance(other, 'waiting')).status).toBe(200)
})

it('学生整单取消及最后一道菜缺货都只释放一个名额', async () => {
  const mixed = await place([chicken, tea])
  const single = await place([chicken])
  await mark(chicken.dishId, (await preview(chicken.dishId)).version)
  const waiting = await (await notify(mixed, mixed.items[0])).json()
  const cancelled = await (await decide(waiting, 'cancel')).json()
  expect(cancelled).toMatchObject({ status: 'cancelled', total: 0 })
  expect(cancelled.items.map((item) => item.state)).toEqual(['removed', 'void'])
  expect(await slotsLeft(mixed.pickupAt)).toBe(1)
  const empty = await (await notify(single, single.items[0])).json()
  expect(empty).toMatchObject({ status: 'cancelled', total: 0, pendingShortage: false })
  expect(await slotsLeft(single.pickupAt)).toBe(2)
  expect((await advance(empty, 'waiting')).status).toBe(409)
})

it('第二道菜也缺货时拒绝旧处理方案，服务端返回当前可保留的明细', async () => {
  const order = await place([chicken, tea, { dishId: 'bibimbap', variantId: 'regular', quantity: 1 }])
  for (const id of [chicken.dishId, tea.dishId]) await mark(id, (await preview(id)).version)
  const first = await (await notify(order, order.items[0])).json()
  const second = await (await notify(first, first.items[1])).json()
  const stale = await decide(first, 'keep')
  expect(stale.status).toBe(409)
  expect((await stale.json()).order.revision).toBe(second.revision)
  expect((await (await decide(second, 'keep')).json()).total).toBe(1800)
})

it('出餐与缺货同时提交只允许一种结果', async () => {
  const order = await place([chicken, tea])
  const cooking = await (await advance(order, 'waiting')).json()
  await mark(chicken.dishId, (await preview(chicken.dishId)).version)
  const results = await Promise.all([advance(cooking, 'cooking'), notify(cooking, cooking.items[0])])
  expect(results.map((r) => r.status).sort()).toEqual([200, 409])
  const row = await (await request('/orders/' + order.id, 'GET', student)).json()
  expect([
    ['ready', false],
    ['cooking', true],
  ]).toContainEqual([row.status, row.pendingShortage])
})

it('同一提交并发请求只创建一笔，事务异常回滚已写入的订单和明细', async () => {
  const body = draft()
  const results = await Promise.all(
    Array.from({ length: 5 }, () => request('/orders', 'POST', student, body)),
  )
  expect(results.map((r) => r.status).sort()).toEqual([200, 200, 200, 200, 201])
  const orders = await Promise.all(results.map((r) => r.json()))
  expect(new Set(orders.map((order) => order.id)).size).toBe(1)
  const { transaction } = await import('../server/db.js')
  await expect(
    transaction(db, async (client) => {
      await client.query("INSERT INTO sessions VALUES('rollback-token','rollback-id','student')")
      throw new Error('simulate failure')
    }),
  ).rejects.toThrow('simulate failure')
  expect((await db.query("SELECT * FROM sessions WHERE token = 'rollback-token'")).rowCount).toBe(0)
})
