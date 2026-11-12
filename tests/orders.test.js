import { afterEach, beforeEach, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { openDatabase } from '../server/db.js'
import { createApp } from '../server/app.js'
import { pickupSlots } from '../server/menu.js'

let directory, db, server, base, student, kitchen
async function start() {
  db = openDatabase(join(directory, 'test.sqlite'))
  server = createApp(db, { password: 'test-staff-key', capacity: 2 }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  base = 'http://127.0.0.1:' + server.address().port + '/api'
}
async function stop() {
  server.closeAllConnections()
  await new Promise((resolve) => server.close(resolve))
  db.close()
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
  directory = mkdtempSync(join(tmpdir(), 'hejian-orders-'))
  await start()
  student = await identity('student')
  kitchen = await identity('kitchen')
})
afterEach(async () => {
  await stop()
  rmSync(directory, { recursive: true })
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
  db.prepare('INSERT INTO sessions VALUES (?, ?, ?)').run('v1-token', 'old-id', 'kitchen')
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
  await changeSupply(true)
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
