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
  server = createApp(db).listen(0, '127.0.0.1')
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
  const res = await request('/session/' + role, 'POST')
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
