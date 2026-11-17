import express from 'express'
import { resolve } from 'node:path'
import { app, listen } from './listen.js'

const staticPages = express.static(resolve('dist'))
// 入口链接发起页面请求，由静态资源中间件返回 Vue 应用。
app.use(['/menu', '/kitchen'], staticPages)
app.use(staticPages)
app.get('/{*path}', (_req, res) => res.sendFile(resolve('dist/index.html')))
listen()
