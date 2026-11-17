import EmbeddedPostgres from 'embedded-postgres'
import pg from 'pg'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { randomBytes } from 'node:crypto'

// 本机开发用独立 PostgreSQL 进程；部署时连接指定数据库。
export async function startPostgres() {
  if (process.env.DATABASE_URL) {
    return { config: { connectionString: process.env.DATABASE_URL }, stop: async () => {} }
  }
  const directory = resolve('data')
  mkdirSync(directory, { recursive: true })
  const settingsFile = join(directory, 'postgres-local.json')
  if (!existsSync(settingsFile)) {
    writeFileSync(
      settingsFile,
      JSON.stringify(
        {
          host: '127.0.0.1',
          port: 55432,
          user: 'campus',
          password: randomBytes(24).toString('hex'),
          database: 'campus_ordering',
        },
        null,
        2,
      ),
      { mode: 0o600, flag: 'wx' },
    )
  }
  const config = JSON.parse(readFileSync(settingsFile, 'utf8'))
  const databaseDir = join(directory, 'postgres')
  mkdirSync(databaseDir, { recursive: true })
  const local = new EmbeddedPostgres({
    databaseDir,
    port: config.port,
    user: config.user,
    password: config.password,
    authMethod: 'scram-sha-256',
    persistent: true,
    autoRehydrateSymlinks: true,
    initdbFlags: ['--encoding=UTF8', '--locale=C'],
    postgresFlags: ['-h', '127.0.0.1'],
    onLog: () => {},
    onError: (message) => console.error(message),
  })
  if (!existsSync(join(databaseDir, 'PG_VERSION'))) await local.initialise()
  await local.start()
  try {
    const admin = new pg.Client({ ...config, database: 'postgres' })
    await admin.connect()
    try {
      const result = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [config.database])
      if (!result.rowCount)
        await admin.query('CREATE DATABASE "' + config.database.replaceAll('"', '""') + '"')
    } finally {
      await admin.end()
    }
  } catch (error) {
    await local.stop()
    throw error
  }
  console.log('本地 PostgreSQL 已启动，端口 ' + config.port)
  return { config, stop: () => local.stop() }
}
