import { createServer } from 'vite'
import { app, server, listen } from './listen.js'

const vite = await createServer({ server: { middlewareMode: true, hmr: { server } } })
app.use(vite.middlewares)
listen()
