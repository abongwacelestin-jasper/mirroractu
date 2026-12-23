/*
 * The fixed top block. From 1280px the date bar, the masthead and the live bar stay at the top
 * together (components/layout/Layout.tsx measures the block and publishes its height as
 * --head-h). Bars inside a page were placed for the masthead alone, 58px once scrolled, so in
 * CSS they add --head-x (styles/index.css): what the block stands above those 58px, and 0 below
 * 1280px, where the masthead still sticks alone. This is the same figure for scripts.
 */
export const HEAD_FIXED = '(min-width: 1280px)'

/** How much taller than the 58px masthead the fixed top block is now, in px; 0 where it is not fixed. */
export function headExtra(): number {
  if (typeof window === 'undefined' || !window.matchMedia(HEAD_FIXED).matches) return 0
  const h = parseFloat(document.documentElement.style.getPropertyValue('--head-h'))
  return Number.isFinite(h) ? Math.max(0, h - 58) : 0
}
