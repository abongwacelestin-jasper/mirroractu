/** Demo mode: development, or a build with VITE_DEMO=true. Only then may snapshot content appear, always labelled "Sample data". */
export const DEMO = import.meta.env.DEV || import.meta.env.VITE_DEMO === 'true'
