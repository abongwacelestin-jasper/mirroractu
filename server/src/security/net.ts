/**
 * Network addresses for the security monitor, without a database: cutting an address down to its
 * network, telling private ranges from public ones, and reading what an administrator typed into
 * the "block" box.
 *
 * Nothing in the monitor stores a full address. An IPv4 address is kept as its /24
 * ("203.0.113.0/24": 256 addresses, usually one office, one street cabinet or one hosting
 * customer), an IPv6 address as its /64 ("2001:db8:1:2::/64": one home or phone, the same cut as
 * rateKey in index.ts and reactionOrigin in headlines/details.ts).
 */

/** The four numbers of an IPv4 address, also when written as IPv6 (::ffff:1.2.3.4). Null if it is not one. */
export function v4Parts(ip: string): number[] | null {
  const m = ip.trim().match(/^(?:::ffff:)?(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/i)
  if (!m) return null
  const parts = m.slice(1).map(Number)
  return parts.every((n) => n <= 255) ? parts : null
}

/** The eight groups of an IPv6 address, lower case without leading zeros. Null if it is not one. */
export function v6Groups(ip: string): string[] | null {
  const s = ip.trim().toLowerCase().split('%')[0]
  if (!s.includes(':') || !/^[0-9a-f:]+$/.test(s) || s.split('::').length > 2) return null
  const [head, tail = ''] = s.split('::')
  const left = head ? head.split(':') : []
  const right = tail ? tail.split(':') : []
  const groups = s.includes('::') ? [...left, ...Array(8 - left.length - right.length).fill('0'), ...right] : left
  if (groups.length !== 8 || (s.includes('::') && left.length + right.length > 7)) return null
  if (!groups.every((g) => /^[0-9a-f]{1,4}$/.test(g))) return null
  return groups.map((g) => g.replace(/^0+(?=.)/, ''))
}

/** One address in a single spelling: "1.2.3.4", or the full eight groups of an IPv6 address. '' if it is neither. */
export function canonicalIp(ip: string): string {
  const v4 = v4Parts(ip)
  if (v4) return v4.join('.')
  const v6 = v6Groups(ip)
  return v6 ? v6.join(':') : ''
}

/** The network an address belongs to, as stored: IPv4 /24, IPv6 /64. '' when it is not an address. */
export function networkOf(ip: string): string {
  const v4 = v4Parts(ip)
  if (v4) return `${v4[0]}.${v4[1]}.${v4[2]}.0/24`
  const v6 = v6Groups(ip)
  return v6 ? `${v6.slice(0, 4).join(':')}::/64` : ''
}

/**
 * Loopback, private, link-local, carrier-grade NAT and the other ranges that are never a
 * stranger on the internet. On this site they are the web servers in front of the API and the
 * private network between services: blocking one would block every reader at once.
 */
export function isPrivate(ip: string): boolean {
  const v4 = v4Parts(ip)
  if (v4) {
    const [a, b] = v4
    return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 192 && b === 0 && v4[2] === 0) || (a === 198 && (b === 18 || b === 19)) || a >= 224
  }
  const v6 = v6Groups(ip)
  if (!v6) return true
  const first = parseInt(v6[0], 16)
  // ::, ::1, unique local fc00::/7, link-local fe80::/10, multicast ff00::/8.
  if (v6.slice(0, 7).every((g) => g === '0')) return true
  return (first & 0xfe00) === 0xfc00 || (first & 0xffc0) === 0xfe80 || (first & 0xff00) === 0xff00
}

export type BlockTarget = { network: string; kind: 'address' | 'range' }

/**
 * What an administrator typed, as a network that can be blocked: one IPv4 address, an IPv4 /24
 * (as the monitor shows it) or an IPv6 /64 (an IPv6 address alone means its /64: one device has
 * the whole /64 to pick from). Anything wider is refused: one typing slip must not block a country.
 */
export function parseBlockTarget(input: string): { ok: true; target: BlockTarget } | { ok: false; error: string } {
  const text = input.trim().toLowerCase()
  if (!text || text.length > 60) return { ok: false, error: 'Enter an address such as 203.0.113.7, or a network such as 203.0.113.0/24.' }
  const [addr, bits, more] = text.split('/')
  if (more !== undefined || (bits !== undefined && !/^\d{1,3}$/.test(bits))) return { ok: false, error: 'That is not an address or a network.' }
  const v4 = v4Parts(addr)
  const v6 = v4 ? null : v6Groups(addr)
  if (!v4 && !v6) return { ok: false, error: 'That is not an address or a network.' }
  if (isPrivate(addr)) return { ok: false, error: 'That is a private or local address: one of our own servers, not a visitor. It cannot be blocked.' }
  if (v4) {
    if (bits === undefined || bits === '32') return { ok: true, target: { network: v4.join('.'), kind: 'address' } }
    if (bits === '24') return { ok: true, target: { network: networkOf(addr), kind: 'range' } }
    return { ok: false, error: 'Block one address, or a /24 network (256 addresses). Wider ranges belong in Cloudflare or the host’s firewall.' }
  }
  if (bits === undefined || bits === '64' || bits === '128') return { ok: true, target: { network: networkOf(addr), kind: 'range' } }
  return { ok: false, error: 'An IPv6 block is always one /64 network (one home or phone).' }
}

/** The two things to look up for one request: its address and its network. Either may be blocked. */
export function blockKeys(ip: string): [string, string] | null {
  const v4 = v4Parts(ip)
  if (v4) return [v4.join('.'), `${v4[0]}.${v4[1]}.${v4[2]}.0/24`]
  const net = networkOf(ip)
  return net ? [net, net] : null
}

/** Whether a blocked network (as parseBlockTarget returns it) covers this address. */
export function covers(network: string, ip: string): boolean {
  const keys = blockKeys(ip)
  return !!keys && (keys[0] === network || keys[1] === network)
}
