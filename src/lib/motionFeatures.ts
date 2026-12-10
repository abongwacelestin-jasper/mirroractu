/**
 * Everything framer-motion needs to animate (springs, gestures, in-view reveals and the shared
 * layoutId transitions of the tab bars). Loaded as a chunk of its own, after the page's own code,
 * by the <LazyMotion> in App.tsx: the components use the lightweight `m` element, which draws at
 * once and starts animating when this arrives.
 */
export { domMax as default } from 'framer-motion'
