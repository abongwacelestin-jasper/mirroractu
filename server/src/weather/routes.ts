/**
 * Weather over HTTP.
 *
 *   GET /api/v1/weather?country=RW   that edition's city: current conditions, three days ahead,
 *                                    the credit MET Norway asks for, when it was fetched and
 *                                    whether it is stale. From stored data only.
 *
 * The international edition and unknown countries get `location: null` and no figures.
 */
import type { FastifyInstance } from 'fastify'

import { weatherFor } from './engine'

export async function weatherRoutes(app: FastifyInstance) {
  app.get('/weather', async (req, reply) => {
    const country = (req.query as { country?: unknown })?.country
    reply.header('Cache-Control', 'public, max-age=300')
    return weatherFor(typeof country === 'string' ? country.slice(0, 3) : undefined)
  })
}
