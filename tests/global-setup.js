import EmbeddedPostgres from 'embedded-postgres'
import { mkdtemp, rm, mkdir } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { createServer } from 'node:net'
import { randomBytes } from 'node:crypto'

export default async function setup({ provide }) {
  const socket = createServer()
  await new Promise((resolve) => socket.listen(0, '127.0.0.1', resolve))
  const port = socket.address().port
  await new Promise((resolve) => socket.close(resolve))
  await mkdir(resolve('data'), { recursive: true })
  const directory = await mkdtemp(resolve('data', 'postgres-test-'))
  await mkdir(join(directory, 'db'))
  const config = {
    host: '127.0.0.1',
    port,
    user: 'campus_test',
    password: randomBytes(24).toString('hex'),
    database: 'postgres',
  }
  const postgres = new EmbeddedPostgres({
    databaseDir: join(directory, 'db'),
    port,
    user: config.user,
    password: config.password,
    persistent: true,
    autoRehydrateSymlinks: true,
    authMethod: 'scram-sha-256',
    initdbFlags: ['--encoding=UTF8', '--locale=C'],
    postgresFlags: ['-h', '127.0.0.1'],
    onLog: () => {},
    onError: (message) => console.error(message),
  })
  await postgres.initialise()
  await postgres.start()
  provide('postgres', config)
  return async () => {
    await postgres.stop()
    await rm(directory, { recursive: true, force: true })
  }
}
