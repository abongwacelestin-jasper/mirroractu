/**
 * Headlines the front page has already put in front of the reader (the stage, the band, the
 * mosaic, the outlets), so the endless feed at its foot does not show them a second time.
 * Filled as the sections draw; read by "Keep reading" as each batch arrives.
 */
const shown = new Set<string>()

export const markShown = (ids: (string | null | undefined)[]) => ids.forEach((id) => id && shown.add(id))
export const isShown = (id: string) => shown.has(id)
