import { networkInterfaces } from 'node:os'
import { resolve } from 'node:path'
import { createServer } from 'node:http'
import { openDatabase } from './db.js'
import { createApp } from './app.js'

export const port = Number(process.env.PORT || 5173)
const db = openDatabase(process.env.ORDER_DB || resolve('data/orders.sqlite'))
export const app = createApp(db)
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
