import { useEffect, useState } from 'react'

/** Whether the window is phone-wide (under 640px), for the few places where a phone gets a shorter block or a different order, not just a different layout. */
export function usePhone() {
  const query = '(max-width: 639.98px)'
  const [phone, setPhone] = useState(() => typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia(query).matches)
  useEffect(() => {
    if (!window.matchMedia) return
    const mq = window.matchMedia(query)
    const on = () => setPhone(mq.matches)
    on()
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  return phone
}
