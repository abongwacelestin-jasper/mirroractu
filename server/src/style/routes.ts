/**
 * The style desks' open-data sections over HTTP (contract: src/live/styleApi.ts).
 *
 *   GET /api/v1/style/archive?desk=fashion    that desk's shelf of objects from The Met's Open
 *                                             Access collection, with the museum's credit. From
 *                                             stored data only. desk: lifestyle, fashion, beauty.
 *   GET /api/v1/style/ingredients             today's cosmetic ingredients from Open Beauty Facts,
 *                                             each with Wikipedia's summary when it has one. From
 *                                             stored data only.
 *   GET /api/v1/style/products?q=nivea+creme  a look-up in Open Beauty Facts by name or barcode:
 *                                             asked of the source on a budget, kept six hours.
 *                                             Twelve a minute per reader at most.
 */
import type { FastifyInstance } from 'fastify'

import { isStyleDesk } from '../../../src/live/styleApi'
import { archiveFor, ingredientShelf } from './engine'
import { lookUp } from './lookup'

export async function styleRoutes(app: FastifyInstance) {
  app.get('/style/archive', async (req, reply) => {
    const desk = (req.query as Record<string, unknown>)?.desk
    if (typeof desk !== 'string' || !isStyleDesk(desk)) return reply.code(400).send({ error: 'Give a desk as ?desk=fashion (or lifestyle, beauty).' })
    reply.header('Cache-Control', 'public, max-age=300')
    return archiveFor(desk)
  })

  app.get('/style/ingredients', async (_req, reply) => {
    reply.header('Cache-Control', 'public, max-age=300')
    return ingredientShelf()
  })

  app.get('/style/products', { config: { rateLimit: { max: 12, timeWindow: '1 minute' } } }, async (req, reply) => {
    const answer = await lookUp((req.query as Record<string, unknown>)?.q)
    if (!answer) return reply.code(400).send({ error: 'Give a product name or a barcode as ?q=, at least three letters or digits.' })
    reply.header('Cache-Control', answer.status === 'ok' ? 'public, max-age=600' : 'no-store')
    return answer
  })
}
