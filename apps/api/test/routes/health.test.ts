import { test } from 'node:test'
import assert from 'node:assert/strict'
import { build } from '../helper'

type StubbedPool = {
  query: (sql: string) => Promise<unknown>
}

function stubPool(app: Awaited<ReturnType<typeof build>>): StubbedPool {
  return app.pg.pool as unknown as StubbedPool
}

test('readiness succeeds when the database answers SELECT 1', async (t) => {
  const app = await build(t)
  const pool = stubPool(app)
  const queries: string[] = []
  pool.query = async (sql: string) => {
    queries.push(sql)
    return { rows: [{ '?column?': 1 }] }
  }

  const res = await app.inject({ method: 'GET', url: '/health/ready' })

  assert.equal(res.statusCode, 200)
  assert.equal(res.payload, '{"status":"ok"}')
  assert.deepEqual(queries, ['SELECT 1'])
})

test('readiness returns unavailable without exposing database error details', async (t) => {
  const app = await build(t)
  const pool = stubPool(app)
  pool.query = async () => {
    throw new Error('connect ECONNREFUSED postgres://fixture:fixture@db.invalid/app')
  }

  const res = await app.inject({ method: 'GET', url: '/health/ready' })

  assert.equal(res.statusCode, 503)
  assert.equal(res.payload, '{"status":"unavailable"}')
})

test('readiness times out against a hanging database query', async (t) => {
  const app = await build(t)
  const pool = stubPool(app)
  let markQueryStarted: (() => void) | undefined
  const queryStarted = new Promise<void>((resolve) => {
    markQueryStarted = resolve
  })
  pool.query = () => {
    markQueryStarted?.()
    return new Promise(() => undefined)
  }

  t.mock.timers.enable({ apis: ['setTimeout'] })
  const responsePromise = app.inject({ method: 'GET', url: '/health/ready' })
  await queryStarted
  t.mock.timers.tick(2_000)
  const res = await responsePromise

  assert.equal(res.statusCode, 503)
  assert.equal(res.payload, '{"status":"unavailable"}')
})
