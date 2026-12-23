/**
 * Weather over HTTP.
 *
 *   GET /api/v1/weather?country=RW   that edition's city: current conditions, three days ahead,
 *                                    the credit MET Norway asks for, when it was fetched and
 *                                    whether it is stale. From stored data only.
 *   …&town=rw-huye                   the same for one of the country's towns (src/data/towns.ts);
 *                                    a town that is not that country's gets the country's city.
 *
 * The international edition and unknown countries get `location: null` and no figures.
 */
import type { FastifyInstance } from 'fastify'

import { weatherFor } from './engine'

export async function weatherRoutes(app: FastifyInstance) {
  app.get('/weather', async (req, reply) => {
    const { country, town } = (req.query ?? {}) as { country?: unknown; town?: unknown }
    reply.header('Cache-Control', 'public, max-age=300')
    return weatherFor(typeof country === 'string' ? country.slice(0, 3) : undefined, typeof town === 'string' ? town.slice(0, 40) : undefined)
  })
}
