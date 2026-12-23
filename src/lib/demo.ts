/**
 * Demo mode: the bundled sample edition, sample sport and other stand-ins are shown only in
 * development or when the site is built with VITE_DEMO=true. Production shows real data only.
 */
export const DEMO = import.meta.env.VITE_DEMO === 'false' ? false : import.meta.env.DEV || import.meta.env.VITE_DEMO === 'true'
