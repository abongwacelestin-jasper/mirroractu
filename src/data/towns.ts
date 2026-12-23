/**
 * Towns the site knows, per country edition (src/data/geo.ts): the weather city first (the
 * capital, or the country's main city where that is plainly the news centre), then the main
 * cities. Coordinates are city centres, at most 4 decimals (MET Norway asks for that); `tz` is
 * the town's own IANA time zone, so "tomorrow" is the town's tomorrow.
 *
 * The reader's place (src/lib/place.ts) is always one of these or a town a proxy header named;
 * the weather engine (server/src/weather) keeps a forecast for each. Only towns we are sure of
 * are listed: a missing town is better than a wrong one. This file imports nothing, so the API
 * reads it too.
 */
export type Town = {
  /** "cm-douala": stable, used in addresses and as the weather key */
  id: string
  /** ISO 3166-1 alpha-2 */
  country: string
  city: string
  lat: number
  lon: number
  tz: string
}

/** Lower case, no accents, single hyphens: "Ngaoundéré" → "ngaoundere". */
export const plainName = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ı/g, 'i')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')

type Row = [city: string, lat: number, lon: number, tz?: string]
const country = (code: string, tz: string, rows: Row[]): Town[] =>
  rows.map(([city, lat, lon, own]) => ({ id: `${code.toLowerCase()}-${plainName(city)}`, country: code, city, lat, lon, tz: own ?? tz }))

/** The first town of each country is the one its weather falls back to. */
export const TOWNS: Town[] = [
  ...country('RW', 'Africa/Kigali', [['Kigali', -1.9441, 30.0619], ['Huye', -2.5967, 29.7394], ['Musanze', -1.4998, 29.6349], ['Rubavu', -1.7028, 29.2564], ['Muhanga', -2.0744, 29.7567], ['Rusizi', -2.4846, 28.9075], ['Rwamagana', -1.9487, 30.4347], ['Nyagatare', -1.2978, 30.3271]]),
  ...country('KE', 'Africa/Nairobi', [['Nairobi', -1.2864, 36.8172], ['Mombasa', -4.0435, 39.6682], ['Kisumu', -0.0917, 34.768], ['Nakuru', -0.3031, 36.08], ['Eldoret', 0.5143, 35.2698], ['Thika', -1.0333, 37.0693], ['Nyeri', -0.4201, 36.9476], ['Malindi', -3.2192, 40.1169]]),
  ...country('UG', 'Africa/Kampala', [['Kampala', 0.3476, 32.5825], ['Entebbe', 0.0512, 32.4637], ['Jinja', 0.4244, 33.2041], ['Gulu', 2.7746, 32.299], ['Mbarara', -0.6072, 30.6545], ['Mbale', 1.0827, 34.175], ['Fort Portal', 0.671, 30.275], ['Arua', 3.0201, 30.9111]]),
  ...country('TZ', 'Africa/Dar_es_Salaam', [['Dar es Salaam', -6.7924, 39.2083], ['Dodoma', -6.163, 35.7516], ['Arusha', -3.3869, 36.683], ['Mwanza', -2.5164, 32.9175], ['Zanzibar City', -6.1659, 39.2026], ['Mbeya', -8.9094, 33.4608], ['Morogoro', -6.8278, 37.6591], ['Tanga', -5.0689, 39.0988]]),
  ...country('BI', 'Africa/Bujumbura', [['Bujumbura', -3.3614, 29.3599], ['Gitega', -3.4264, 29.9306], ['Ngozi', -2.9075, 29.8306]]),
  ...country('CD', 'Africa/Lubumbashi', [['Kinshasa', -4.4419, 15.2663, 'Africa/Kinshasa'], ['Lubumbashi', -11.6876, 27.5026], ['Goma', -1.6585, 29.2205], ['Bukavu', -2.4908, 28.8428], ['Kisangani', 0.5153, 25.191], ['Mbuji-Mayi', -6.136, 23.5898], ['Kananga', -5.8962, 22.4166], ['Kolwezi', -10.7148, 25.4667], ['Matadi', -5.8386, 13.4631, 'Africa/Kinshasa']]),
  ...country('ET', 'Africa/Addis_Ababa', [['Addis Ababa', 9.0054, 38.7636], ['Dire Dawa', 9.6009, 41.8501], ['Mekelle', 13.4967, 39.4753], ['Bahir Dar', 11.5742, 37.3614], ['Gondar', 12.603, 37.4521], ['Hawassa', 7.0504, 38.4955], ['Adama', 8.54, 39.27], ['Jimma', 7.6734, 36.8344]]),
  ...country('SD', 'Africa/Khartoum', [['Khartoum', 15.5007, 32.5599], ['Omdurman', 15.6445, 32.4777], ['Port Sudan', 19.6158, 37.2164], ['Kassala', 15.451, 36.4], ['El Obeid', 13.1842, 30.2167], ['Nyala', 12.0489, 24.8807], ['Wad Madani', 14.4012, 33.5199]]),
  ...country('SS', 'Africa/Juba', [['Juba', 4.8594, 31.5713], ['Wau', 7.7029, 27.9953], ['Malakal', 9.5334, 31.6605]]),
  ...country('EG', 'Africa/Cairo', [['Cairo', 30.0444, 31.2357], ['Alexandria', 31.2001, 29.9187], ['Port Said', 31.2653, 32.3019], ['Suez', 29.9668, 32.5498], ['Mansoura', 31.0409, 31.3785], ['Luxor', 25.6872, 32.6396], ['Aswan', 24.0889, 32.8998], ['Sharm El Sheikh', 27.9158, 34.33]]),
  ...country('MA', 'Africa/Casablanca', [['Rabat', 34.0209, -6.8416], ['Casablanca', 33.5731, -7.5898], ['Marrakesh', 31.6295, -7.9811], ['Fès', 34.0181, -5.0078], ['Tangier', 35.7595, -5.834], ['Agadir', 30.4278, -9.5981], ['Meknès', 33.8935, -5.5473], ['Oujda', 34.6814, -1.9086]]),
  ...country('NG', 'Africa/Lagos', [['Lagos', 6.5244, 3.3792], ['Abuja', 9.0765, 7.3986], ['Kano', 12.0022, 8.592], ['Ibadan', 7.3775, 3.947], ['Port Harcourt', 4.8156, 7.0498], ['Benin City', 6.335, 5.6037], ['Kaduna', 10.5105, 7.4165], ['Enugu', 6.4584, 7.5464], ['Maiduguri', 11.8333, 13.15]]),
  ...country('GH', 'Africa/Accra', [['Accra', 5.6037, -0.187], ['Kumasi', 6.6885, -1.6244], ['Tamale', 9.4034, -0.8424], ['Sekondi-Takoradi', 4.934, -1.7137], ['Cape Coast', 5.1053, -1.2466], ['Tema', 5.6698, -0.0166]]),
  ...country('SN', 'Africa/Dakar', [['Dakar', 14.7167, -17.4677], ['Thiès', 14.791, -16.9359], ['Saint-Louis', 16.0326, -16.4818], ['Touba', 14.85, -15.8833], ['Kaolack', 14.1652, -16.0758], ['Ziguinchor', 12.5681, -16.2733]]),
  ...country('CI', 'Africa/Abidjan', [['Abidjan', 5.36, -4.0083], ['Yamoussoukro', 6.8276, -5.2893], ['Bouaké', 7.6906, -5.03], ['San-Pédro', 4.7485, -6.6363], ['Korhogo', 9.458, -5.6297], ['Daloa', 6.8774, -6.4502]]),
  ...country('CM', 'Africa/Douala', [['Yaoundé', 3.848, 11.5021], ['Douala', 4.0511, 9.7679], ['Bamenda', 5.9597, 10.146], ['Bafoussam', 5.4778, 10.4176], ['Garoua', 9.3014, 13.3977], ['Maroua', 10.591, 14.3159], ['Ngaoundéré', 7.3277, 13.5847], ['Limbe', 4.0244, 9.2149], ['Buea', 4.1527, 9.241], ['Kribi', 2.9406, 9.91], ['Bertoua', 4.5773, 13.6846]]),
  ...country('ZA', 'Africa/Johannesburg', [['Johannesburg', -26.2041, 28.0473], ['Cape Town', -33.9249, 18.4241], ['Durban', -29.8587, 31.0218], ['Pretoria', -25.7479, 28.2293], ['Gqeberha', -33.9608, 25.6022], ['Bloemfontein', -29.0852, 26.1596], ['East London', -33.0153, 27.9116], ['Polokwane', -23.9045, 29.4689], ['Mbombela', -25.4753, 30.9694]]),
  ...country('ZW', 'Africa/Harare', [['Harare', -17.8252, 31.0335], ['Bulawayo', -20.1325, 28.6265], ['Mutare', -18.9707, 32.6709], ['Gweru', -19.45, 29.8167], ['Masvingo', -20.0637, 30.8277], ['Victoria Falls', -17.9243, 25.8572]]),
  ...country('GB', 'Europe/London', [['London', 51.5074, -0.1278], ['Birmingham', 52.4862, -1.8904], ['Manchester', 53.4808, -2.2426], ['Glasgow', 55.8642, -4.2518], ['Edinburgh', 55.9533, -3.1883], ['Liverpool', 53.4084, -2.9916], ['Leeds', 53.8008, -1.5491], ['Bristol', 51.4545, -2.5879], ['Cardiff', 51.4816, -3.1791], ['Belfast', 54.5973, -5.9301], ['Newcastle upon Tyne', 54.9783, -1.6178]]),
  ...country('FR', 'Europe/Paris', [['Paris', 48.8566, 2.3522], ['Marseille', 43.2965, 5.3698], ['Lyon', 45.764, 4.8357], ['Toulouse', 43.6047, 1.4442], ['Nice', 43.7102, 7.262], ['Nantes', 47.2184, -1.5536], ['Strasbourg', 48.5734, 7.7521], ['Bordeaux', 44.8378, -0.5792], ['Lille', 50.6292, 3.0573], ['Rennes', 48.1173, -1.6778], ['Montpellier', 43.6108, 3.8767]]),
  ...country('DE', 'Europe/Berlin', [['Berlin', 52.52, 13.405], ['Hamburg', 53.5511, 9.9937], ['Munich', 48.1351, 11.582], ['Cologne', 50.9375, 6.9603], ['Frankfurt', 50.1109, 8.6821], ['Stuttgart', 48.7758, 9.1829], ['Düsseldorf', 51.2277, 6.7735], ['Leipzig', 51.3397, 12.3731], ['Dresden', 51.0504, 13.7373], ['Hanover', 52.3759, 9.732], ['Nuremberg', 49.4521, 11.0767]]),
  ...country('TR', 'Europe/Istanbul', [['Ankara', 39.9334, 32.8597], ['Istanbul', 41.0082, 28.9784], ['İzmir', 38.4237, 27.1428], ['Bursa', 40.1885, 29.061], ['Antalya', 36.8969, 30.7133], ['Adana', 37.0, 35.3213], ['Gaziantep', 37.0662, 37.3833], ['Konya', 37.8746, 32.4932], ['Trabzon', 41.0027, 39.7168]]),
  ...country('US', 'America/New_York', [['Washington', 38.9072, -77.0369], ['New York', 40.7128, -74.006], ['Los Angeles', 34.0522, -118.2437, 'America/Los_Angeles'], ['Chicago', 41.8781, -87.6298, 'America/Chicago'], ['Houston', 29.7604, -95.3698, 'America/Chicago'], ['Miami', 25.7617, -80.1918], ['Atlanta', 33.749, -84.388], ['Boston', 42.3601, -71.0589], ['Philadelphia', 39.9526, -75.1652], ['Dallas', 32.7767, -96.797, 'America/Chicago'], ['Denver', 39.7392, -104.9903, 'America/Denver'], ['Phoenix', 33.4484, -112.074, 'America/Phoenix'], ['San Francisco', 37.7749, -122.4194, 'America/Los_Angeles'], ['Seattle', 47.6062, -122.3321, 'America/Los_Angeles']]),
  ...country('CA', 'America/Toronto', [['Ottawa', 45.4215, -75.6972], ['Toronto', 43.6532, -79.3832], ['Montreal', 45.5019, -73.5674], ['Vancouver', 49.2827, -123.1207, 'America/Vancouver'], ['Calgary', 51.0447, -114.0719, 'America/Edmonton'], ['Edmonton', 53.5461, -113.4938, 'America/Edmonton'], ['Winnipeg', 49.8951, -97.1384, 'America/Winnipeg'], ['Quebec City', 46.8139, -71.208], ['Halifax', 44.6488, -63.5752, 'America/Halifax']]),
  ...country('BR', 'America/Sao_Paulo', [['Brasília', -15.7939, -47.8828], ['São Paulo', -23.5505, -46.6333], ['Rio de Janeiro', -22.9068, -43.1729], ['Salvador', -12.9777, -38.5016, 'America/Bahia'], ['Fortaleza', -3.7319, -38.5267, 'America/Fortaleza'], ['Belo Horizonte', -19.9167, -43.9345], ['Manaus', -3.119, -60.0217, 'America/Manaus'], ['Curitiba', -25.4284, -49.2733], ['Recife', -8.0476, -34.877, 'America/Recife'], ['Porto Alegre', -30.0346, -51.2177]]),
  ...country('IN', 'Asia/Kolkata', [['New Delhi', 28.6139, 77.209], ['Mumbai', 19.076, 72.8777], ['Bengaluru', 12.9716, 77.5946], ['Chennai', 13.0827, 80.2707], ['Kolkata', 22.5726, 88.3639], ['Hyderabad', 17.385, 78.4867], ['Ahmedabad', 23.0225, 72.5714], ['Pune', 18.5204, 73.8567], ['Jaipur', 26.9124, 75.7873], ['Lucknow', 26.8467, 80.9462]]),
  ...country('CN', 'Asia/Shanghai', [['Beijing', 39.9042, 116.4074], ['Shanghai', 31.2304, 121.4737], ['Guangzhou', 23.1291, 113.2644], ['Shenzhen', 22.5431, 114.0579], ['Chengdu', 30.5728, 104.0668], ['Chongqing', 29.563, 106.5516], ['Wuhan', 30.5928, 114.3055], ['Xi’an', 34.3416, 108.9398], ['Hangzhou', 30.2741, 120.1551], ['Nanjing', 32.0603, 118.7969]]),
  ...country('JP', 'Asia/Tokyo', [['Tokyo', 35.6762, 139.6503], ['Osaka', 34.6937, 135.5023], ['Yokohama', 35.4437, 139.638], ['Nagoya', 35.1815, 136.9066], ['Sapporo', 43.0618, 141.3545], ['Fukuoka', 33.5904, 130.4017], ['Kyoto', 35.0116, 135.7681], ['Kobe', 34.6901, 135.1955], ['Hiroshima', 34.3853, 132.4553], ['Sendai', 38.2682, 140.8694]]),
  ...country('KR', 'Asia/Seoul', [['Seoul', 37.5665, 126.978], ['Busan', 35.1796, 129.0756], ['Incheon', 37.4563, 126.7052], ['Daegu', 35.8714, 128.6014], ['Daejeon', 36.3504, 127.3845], ['Gwangju', 35.1595, 126.8526], ['Ulsan', 35.5384, 129.3114], ['Jeju City', 33.4996, 126.5312]]),
  ...country('AE', 'Asia/Dubai', [['Dubai', 25.2048, 55.2708], ['Abu Dhabi', 24.4539, 54.3773], ['Sharjah', 25.3463, 55.4209], ['Al Ain', 24.2075, 55.7447], ['Ras Al Khaimah', 25.7895, 55.9432], ['Fujairah', 25.1288, 56.3265]]),
  ...country('AU', 'Australia/Sydney', [['Sydney', -33.8688, 151.2093], ['Canberra', -35.2809, 149.13], ['Melbourne', -37.8136, 144.9631, 'Australia/Melbourne'], ['Brisbane', -27.4698, 153.0251, 'Australia/Brisbane'], ['Perth', -31.9523, 115.8613, 'Australia/Perth'], ['Adelaide', -34.9285, 138.6007, 'Australia/Adelaide'], ['Hobart', -42.8821, 147.3272, 'Australia/Hobart'], ['Darwin', -12.4634, 130.8456, 'Australia/Darwin'], ['Gold Coast', -28.0167, 153.4, 'Australia/Brisbane']]),
  ...country('NZ', 'Pacific/Auckland', [['Wellington', -41.2865, 174.7762], ['Auckland', -36.8485, 174.7633], ['Christchurch', -43.5321, 172.6362], ['Hamilton', -37.787, 175.2793], ['Tauranga', -37.6878, 176.1651], ['Dunedin', -45.8788, 170.5028]]),
]

/** A country's towns, its weather city first. Empty for the international edition. */
export const townsOf = (code: string | undefined) => TOWNS.filter((t) => t.country === (code ?? '').toUpperCase())
export const townById = (id: string | undefined | null) => (id ? TOWNS.find((t) => t.id === id) ?? null : null)
/** The town of that name in that country ("douala", "Douala" and "DOUALA" are one). */
export const townNamed = (code: string, city: string) => {
  const name = plainName(city)
  return name ? townsOf(code).find((t) => plainName(t.city) === name) ?? null : null
}

/** Great-circle distance in km. */
export function distanceKm(a: { lat: number; lon: number }, b: { lat: number; lon: number }) {
  const R = 6371
  const rad = (d: number) => (d * Math.PI) / 180
  const dLat = rad(b.lat - a.lat)
  const dLon = rad(b.lon - a.lon)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(h))
}

/** The nearest listed town within `maxKm`, and how far it is. Null when none is that near. */
export function nearestTown(at: { lat: number; lon: number }, maxKm: number, within: Town[] = TOWNS): { town: Town; km: number } | null {
  let best: { town: Town; km: number } | null = null
  for (const town of within) {
    const km = distanceKm(at, town)
    if (km <= maxKm && (!best || km < best.km)) best = { town, km }
  }
  return best
}
