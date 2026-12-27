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
 *   GET /api/v1/flights/search?q=WB464    flights seen in the last ten days, by callsign, flight
 *                                         number, airline or city (&from=HRYR: that airport's first)
 *   GET /api/v1/flights/flight/:callsign  one flight: where it is now, and when it was seen
 *   GET /api/v1/admin/flights             staff: the engine's sources, budgets and each airport's
 *                                         last fetch and error (why a board is empty)
 */
import type { FastifyInstance } from 'fastify'

import { requireUser, throughAdminGateway } from '../auth'
import { airportList, boardFor, flightsStatus } from './engine'
import { faresFrom } from './fares'
import { flightDetail, searchFlights } from './flight'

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

  app.get('/flights/search', { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async (req, reply) => {
    const query = (req.query ?? {}) as Record<string, unknown>
    const from = /^[A-Za-z]{4}$/.test(String(query.from ?? '')) ? String(query.from).toUpperCase() : null
    reply.header('Cache-Control', 'public, max-age=30')
    return searchFlights(String(query.q ?? '').slice(0, 40), from)
  })

  // A flight's view may cost one request to an open tracker (flight.ts): few per address, and only for flights we know.
  app.get('/flights/flight/:callsign', { config: { rateLimit: { max: 20, timeWindow: '10 minutes' } } }, async (req, reply) => {
    const callsign = String((req.params as { callsign?: unknown })?.callsign ?? '').toUpperCase()
    const flight = /^[A-Z0-9]{2,8}$/.test(callsign) ? await flightDetail(callsign) : null
    if (!flight) return reply.code(404).send({ error: 'Nothing is known about that flight.' })
    reply.header('Cache-Control', 'public, max-age=30')
    return flight
  })

  // Staff only, and only through the dashboard's own web server, like every other /admin route.
  await app.register(async (admin) => {
    admin.addHook('onRequest', async (req, reply) => {
      if (!throughAdminGateway(req)) return reply.code(404).send({ error: 'Not found.' })
    })
    admin.addHook('preHandler', requireUser())
    admin.addHook('onSend', async (_req, reply) => {
      reply.header('Cache-Control', 'no-store')
    })
    admin.get('/admin/flights', async () => flightsStatus())
  })
}
