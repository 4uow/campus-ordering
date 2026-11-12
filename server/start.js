import express from 'express'
import { resolve } from 'node:path'
import { app, listen } from './listen.js'

app.use(express.static(resolve('dist')))
app.get('/{*path}', (_req, res) => res.sendFile(resolve('dist/index.html')))
listen()
