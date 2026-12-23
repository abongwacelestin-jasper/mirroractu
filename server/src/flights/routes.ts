/**
 * Flights over HTTP (contract: src/live/flightsApi.ts). From stored data only, except fares,
 * which are asked of the fare provider at most every few hours per listed airport.
 *
 *   GET /api/v1/flights/airports          the airports the site knows, for the picker
 *   GET /api/v1/flights/airport/:icao     one airport's board: departures and arrivals seen in the
 *                                         last 12 hours, aircraft around it now, the last week's
 *                                         airlines and destinations, with its age and OpenSky's credit
 *   GET /api/v1/flights/fares?from=KGL    cheapest known fares from a listed airport (IATA), or
 *                                         { configured: false, fares: [] } with no fare provider
 */
import type { FastifyInstance } from 'fastify'

import { airportList, boardFor } from './engine'
import { faresFrom } from './fares'

export async function flightsRoutes(app: FastifyInstance) {
  app.get('/flights/airports', async (_req, reply) => {
    reply.header('Cache-Control', 'public, max-age=3600')
    return { airports: airportList() }
  })

  app.get('/flights/airport/:icao', async (req, reply) => {
    const icao = String((req.params as { icao?: unknown })?.icao ?? '').toUpperCase()
    const board = /^[A-Z]{4}$/.test(icao) ? await boardFor(icao) : null
    if (!board) return reply.code(404).send({ error: 'Unknown airport.' })
    reply.header('Cache-Control', 'public, max-age=20')
    return board
  })

  app.get('/flights/fares', async (req, reply) => {
    const from = String((req.query as Record<string, unknown>)?.from ?? '').toUpperCase()
    if (!/^[A-Z]{3}$/.test(from)) return reply.code(400).send({ error: 'Give an airport as ?from=KGL.' })
    const answer = await faresFrom(from)
    if (!answer) return reply.code(404).send({ error: 'Unknown airport.' })
    reply.header('Cache-Control', 'public, max-age=600')
    return answer
  })
}
