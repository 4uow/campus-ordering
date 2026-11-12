import { join, dirname } from 'node:path'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { networkInterfaces } from 'node:os'
import { resolve } from 'node:path'
import { createServer } from 'node:http'
import { openDatabase } from './db.js'
import { createApp } from './app.js'

export const port = Number(process.env.PORT || 5173)
const filename = process.env.ORDER_DB || resolve('data/orders.sqlite')
const db = openDatabase(filename)
function staffPassword() {
  if (process.env.KITCHEN_PASSWORD) return process.env.KITCHEN_PASSWORD
  const file = join(dirname(filename), 'staff-access.txt')
  if (!existsSync(file))
    writeFileSync(file, randomBytes(12).toString('base64url'), { mode: 0o600, flag: 'wx' })
  console.log('档口登录口令保存在：' + file)
  return readFileSync(file, 'utf8').trim()
}
export const app = createApp(db, { password: staffPassword() })
export const server = createServer(app)

export function listen() {
  server.on('error', (error) => {
    console.error(
      error.code === 'EADDRINUSE'
        ? '端口 ' + port + ' 已占用，请关闭旧服务或通过 PORT 指定其他端口。'
        : error.message,
    )
    process.exit(1)
  })
  server.listen(port, '0.0.0.0', () => {
    console.log('禾间食堂已启动\n本机：http://localhost:' + port)
    for (const [name, addresses] of Object.entries(networkInterfaces())) {
      for (const address of addresses) {
        if (address.family === 'IPv4' && !address.internal && !address.address.startsWith('169.254.')) {
          console.log('同网访问（' + name + '）：http://' + address.address + ':' + port)
        }
      }
    }
  })
}
