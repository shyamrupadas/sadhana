import { FastifyPluginAsync } from 'fastify'

const READINESS_TIMEOUT_MS = 1_500

const healthRoutes: FastifyPluginAsync = async (fastify): Promise<void> => {
  fastify.get('/health/ready', async (_request, reply) => {
    let timer: ReturnType<typeof setTimeout> | undefined

    try {
      await Promise.race([
        fastify.pg.pool.query('SELECT 1'),
        new Promise<never>((_resolve, reject) => {
          timer = setTimeout(
            () => reject(new Error('Readiness check timed out')),
            READINESS_TIMEOUT_MS
          )
        }),
      ])

      return reply.code(200).send({ status: 'ok' })
    } catch {
      fastify.log.error('Database readiness check failed')
      return reply.code(503).send({ status: 'unavailable' })
    } finally {
      if (timer) clearTimeout(timer)
    }
  })
}

export default healthRoutes
