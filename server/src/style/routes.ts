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
 *   GET /api/v1/style/ingredients/all         every ingredient held: to search and browse by function.
 *   GET /api/v1/style/ingredient/:slug        one ingredient's whole record. 404 when not held.
 *   GET /api/v1/style/product/:code           one product's record, by barcode: from the look-up that
 *                                             returned it, else one read of the source on a budget,
 *                                             kept six hours. Twenty a minute per reader at most.
 *   GET /api/v1/style/object/:id?desk=        one museum object's record. 404 when no shelf showed it.
 *
 * Everything but the look-up and a product opened cold is from stored data only.
 */
import type { FastifyInstance } from 'fastify'

import { isIngredientSlug, isStyleDesk } from '../../../src/live/styleApi'
import { archiveFor, archiveObject, ingredientIndex, ingredientRecord, ingredientShelf } from './engine'
import { lookUp, productPage } from './lookup'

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

  app.get('/style/ingredients/all', async (_req, reply) => {
    reply.header('Cache-Control', 'public, max-age=300')
    return ingredientIndex()
  })

  app.get('/style/ingredient/:slug', async (req, reply) => {
    const slug = String((req.params as { slug?: unknown })?.slug ?? '')
    const answer = isIngredientSlug(slug) ? await ingredientRecord(slug) : null
    if (!answer) return reply.code(404).send({ error: 'No record of that ingredient is held.' })
    reply.header('Cache-Control', 'public, max-age=300')
    return answer
  })

  app.get('/style/object/:id', async (req, reply) => {
    const id = String((req.params as { id?: unknown })?.id ?? '')
    const desk = (req.query as Record<string, unknown>)?.desk
    const answer = /^\d{1,10}$/.test(id) ? await archiveObject(Number(id), typeof desk === 'string' && isStyleDesk(desk) ? desk : null) : null
    if (!answer) return reply.code(404).send({ error: 'That object has not been on a shelf here.' })
    reply.header('Cache-Control', 'public, max-age=300')
    return answer
  })

  app.get('/style/product/:code', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req, reply) => {
    const answer = await productPage(String((req.params as { code?: unknown })?.code ?? ''))
    if (!answer) return reply.code(400).send({ error: 'A product is opened by the digits under its barcode.' })
    if (answer.status === 'none') return reply.code(404).send(answer)
    reply.header('Cache-Control', answer.status === 'ok' ? 'public, max-age=600' : 'no-store')
    return answer
  })

  app.get('/style/products', { config: { rateLimit: { max: 12, timeWindow: '1 minute' } } }, async (req, reply) => {
    const answer = await lookUp((req.query as Record<string, unknown>)?.q)
    if (!answer) return reply.code(400).send({ error: 'Give a product name or a barcode as ?q=, at least three letters or digits.' })
    reply.header('Cache-Control', answer.status === 'ok' ? 'public, max-age=600' : 'no-store')
    return answer
  })
}
