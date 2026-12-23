/**
 * The airports and airlines the Flights page knows. Static and checked by hand.
 *
 *   AIRPORTS   boards the site can show: the main international airport of each country edition
 *              (src/data/geo.ts), plus the regional hubs readers fly through. Kigali first.
 *              ICAO and IATA codes, the airport's own coordinates (the reference point, used for
 *              the box we ask OpenSky about), its elevation in metres (to tell a climb-out from a
 *              cruise) and its IANA time zone (for local times on the page).
 *   PLACES     other airports often seen at the other end of a flight, so a movement can say
 *              "Doha" rather than "OTHH". Codes, city and country only.
 *   AIRLINES   ICAO airline designator (the first three letters of a callsign) to the airline's
 *              name. Only designators we are sure of: an unknown prefix shows no airline at all.
 *
 * Sudan: Khartoum airport (HSSS) was closed by the war in April 2023; Port Sudan (HSPN) has
 * carried the country's international flights since. Both are listed.
 */
import type { Airport } from '../../../src/live/flightsApi'
import { COUNTRIES } from '../../../src/data/geo'

export type KnownAirport = Airport & { /** metres above sea level */ elev: number; /** the edition it serves, if any */ edition?: string }
export type Place = Pick<Airport, 'icao' | 'iata' | 'city' | 'country'>

const A = (icao: string, iata: string, name: string, city: string, country: string, lat: number, lon: number, elev: number, tz: string, edition?: string): KnownAirport => ({
  icao, iata, name, city, country, lat, lon, elev, tz, ...(edition ? { edition } : {}),
})

/** Kigali is first: it is always fetched, whoever is looking. */
export const HOME = 'HRYR'

export const AIRPORTS: KnownAirport[] = [
  // Country editions
  A('HRYR', 'KGL', 'Kigali International Airport', 'Kigali', 'RW', -1.9686, 30.1395, 1491, 'Africa/Kigali', 'RW'),
  A('HKJK', 'NBO', 'Jomo Kenyatta International Airport', 'Nairobi', 'KE', -1.3192, 36.9278, 1624, 'Africa/Nairobi', 'KE'),
  A('HUEN', 'EBB', 'Entebbe International Airport', 'Entebbe', 'UG', 0.0424, 32.4435, 1155, 'Africa/Kampala', 'UG'),
  A('HTDA', 'DAR', 'Julius Nyerere International Airport', 'Dar es Salaam', 'TZ', -6.8781, 39.2026, 55, 'Africa/Dar_es_Salaam', 'TZ'),
  A('HBBA', 'BJM', 'Melchior Ndadaye International Airport', 'Bujumbura', 'BI', -3.324, 29.3185, 787, 'Africa/Bujumbura', 'BI'),
  A('FZAA', 'FIH', "N'djili International Airport", 'Kinshasa', 'CD', -4.3858, 15.4446, 313, 'Africa/Kinshasa', 'CD'),
  A('HAAB', 'ADD', 'Addis Ababa Bole International Airport', 'Addis Ababa', 'ET', 8.9779, 38.7993, 2334, 'Africa/Addis_Ababa', 'ET'),
  A('HSPN', 'PZU', 'Port Sudan New International Airport', 'Port Sudan', 'SD', 19.4336, 37.2341, 41, 'Africa/Khartoum', 'SD'),
  A('HSSS', 'KRT', 'Khartoum International Airport', 'Khartoum', 'SD', 15.5895, 32.5532, 382, 'Africa/Khartoum'),
  A('HJJJ', 'JUB', 'Juba International Airport', 'Juba', 'SS', 4.872, 31.6011, 461, 'Africa/Juba', 'SS'),
  A('HECA', 'CAI', 'Cairo International Airport', 'Cairo', 'EG', 30.1219, 31.4056, 116, 'Africa/Cairo', 'EG'),
  A('GMMN', 'CMN', 'Mohammed V International Airport', 'Casablanca', 'MA', 33.3675, -7.59, 200, 'Africa/Casablanca', 'MA'),
  A('DNMM', 'LOS', 'Murtala Muhammed International Airport', 'Lagos', 'NG', 6.5774, 3.3212, 41, 'Africa/Lagos', 'NG'),
  A('DGAA', 'ACC', 'Kotoka International Airport', 'Accra', 'GH', 5.6052, -0.1668, 62, 'Africa/Accra', 'GH'),
  A('GOBD', 'DSS', 'Blaise Diagne International Airport', 'Dakar', 'SN', 14.67, -17.0733, 88, 'Africa/Dakar', 'SN'),
  A('DIAP', 'ABJ', 'Félix-Houphouët-Boigny International Airport', 'Abidjan', 'CI', 5.2614, -3.9263, 7, 'Africa/Abidjan', 'CI'),
  A('FKKD', 'DLA', 'Douala International Airport', 'Douala', 'CM', 4.0061, 9.7195, 10, 'Africa/Douala', 'CM'),
  A('FAOR', 'JNB', 'O. R. Tambo International Airport', 'Johannesburg', 'ZA', -26.1392, 28.246, 1694, 'Africa/Johannesburg', 'ZA'),
  A('FVRG', 'HRE', 'Robert Gabriel Mugabe International Airport', 'Harare', 'ZW', -17.9318, 31.0928, 1490, 'Africa/Harare', 'ZW'),
  A('EGLL', 'LHR', 'London Heathrow Airport', 'London', 'GB', 51.47, -0.4543, 25, 'Europe/London', 'GB'),
  A('LFPG', 'CDG', 'Paris Charles de Gaulle Airport', 'Paris', 'FR', 49.0097, 2.5479, 119, 'Europe/Paris', 'FR'),
  A('EDDF', 'FRA', 'Frankfurt Airport', 'Frankfurt', 'DE', 50.0379, 8.5622, 111, 'Europe/Berlin', 'DE'),
  A('LTFM', 'IST', 'Istanbul Airport', 'Istanbul', 'TR', 41.2753, 28.7519, 99, 'Europe/Istanbul', 'TR'),
  A('KJFK', 'JFK', 'John F. Kennedy International Airport', 'New York', 'US', 40.6413, -73.7781, 4, 'America/New_York', 'US'),
  A('CYYZ', 'YYZ', 'Toronto Pearson International Airport', 'Toronto', 'CA', 43.6777, -79.6248, 173, 'America/Toronto', 'CA'),
  A('SBGR', 'GRU', 'São Paulo/Guarulhos International Airport', 'São Paulo', 'BR', -23.4356, -46.4731, 750, 'America/Sao_Paulo', 'BR'),
  A('VIDP', 'DEL', 'Indira Gandhi International Airport', 'Delhi', 'IN', 28.5562, 77.1, 237, 'Asia/Kolkata', 'IN'),
  A('ZBAA', 'PEK', 'Beijing Capital International Airport', 'Beijing', 'CN', 40.0799, 116.6031, 35, 'Asia/Shanghai', 'CN'),
  A('RJAA', 'NRT', 'Narita International Airport', 'Tokyo', 'JP', 35.772, 140.3929, 43, 'Asia/Tokyo', 'JP'),
  A('RKSI', 'ICN', 'Incheon International Airport', 'Seoul', 'KR', 37.4602, 126.4407, 7, 'Asia/Seoul', 'KR'),
  A('OMDB', 'DXB', 'Dubai International Airport', 'Dubai', 'AE', 25.2532, 55.3657, 19, 'Asia/Dubai', 'AE'),
  A('YSSY', 'SYD', 'Sydney Kingsford Smith Airport', 'Sydney', 'AU', -33.9399, 151.1753, 6, 'Australia/Sydney', 'AU'),
  A('NZAA', 'AKL', 'Auckland Airport', 'Auckland', 'NZ', -37.0082, 174.785, 7, 'Pacific/Auckland', 'NZ'),
  // Regional hubs not already above
  A('OTHH', 'DOH', 'Hamad International Airport', 'Doha', 'QA', 25.2731, 51.6081, 4, 'Asia/Qatar'),
  A('EBBR', 'BRU', 'Brussels Airport', 'Brussels', 'BE', 50.901, 4.4844, 56, 'Europe/Brussels'),
  A('EHAM', 'AMS', 'Amsterdam Airport Schiphol', 'Amsterdam', 'NL', 52.3105, 4.7683, -3, 'Europe/Amsterdam'),
]

const P = (icao: string, iata: string, city: string, country: string): Place => ({ icao, iata, city, country })

export const PLACES: Place[] = [
  // East and Central Africa
  P('HKMO', 'MBA', 'Mombasa', 'KE'), P('HKKI', 'KIS', 'Kisumu', 'KE'), P('HKEL', 'EDL', 'Eldoret', 'KE'),
  P('HTKJ', 'JRO', 'Kilimanjaro', 'TZ'), P('HTZA', 'ZNZ', 'Zanzibar', 'TZ'), P('HTMW', 'MWZ', 'Mwanza', 'TZ'),
  P('HRZA', 'KME', 'Kamembe', 'RW'), P('FZNA', 'GOM', 'Goma', 'CD'), P('FZQA', 'FBM', 'Lubumbashi', 'CD'),
  P('HADR', 'DIR', 'Dire Dawa', 'ET'), P('HDAM', 'JIB', 'Djibouti', 'DJ'), P('HCMM', 'MGQ', 'Mogadishu', 'SO'),
  P('FMMI', 'TNR', 'Antananarivo', 'MG'), P('FIMP', 'MRU', 'Mauritius', 'MU'), P('FSIA', 'SEZ', 'Mahé', 'SC'),
  // Southern Africa
  P('FACT', 'CPT', 'Cape Town', 'ZA'), P('FALE', 'DUR', 'Durban', 'ZA'), P('FQMA', 'MPM', 'Maputo', 'MZ'),
  P('FLKK', 'LUN', 'Lusaka', 'ZM'), P('FWKI', 'LLW', 'Lilongwe', 'MW'), P('FBSK', 'GBE', 'Gaborone', 'BW'),
  P('FYWH', 'WDH', 'Windhoek', 'NA'), P('FVFA', 'VFA', 'Victoria Falls', 'ZW'), P('FNLU', 'LAD', 'Luanda', 'AO'),
  // West Africa
  P('DNAA', 'ABV', 'Abuja', 'NG'), P('DNPO', 'PHC', 'Port Harcourt', 'NG'), P('DNKN', 'KAN', 'Kano', 'NG'),
  P('FKYS', 'NSI', 'Yaoundé', 'CM'), P('FOOL', 'LBV', 'Libreville', 'GA'), P('FCBB', 'BZV', 'Brazzaville', 'CG'),
  P('DBBB', 'COO', 'Cotonou', 'BJ'), P('DXXX', 'LFW', 'Lomé', 'TG'), P('DFFD', 'OUA', 'Ouagadougou', 'BF'),
  P('GABS', 'BKO', 'Bamako', 'ML'), P('GUCY', 'CKY', 'Conakry', 'GN'), P('GLRB', 'ROB', 'Monrovia', 'LR'),
  P('GFLL', 'FNA', 'Freetown', 'SL'), P('GBYD', 'BJL', 'Banjul', 'GM'), P('DRRN', 'NIM', 'Niamey', 'NE'),
  P('FTTJ', 'NDJ', "N'Djamena", 'TD'),
  // North Africa
  P('HEGN', 'HRG', 'Hurghada', 'EG'), P('HESH', 'SSH', 'Sharm el-Sheikh', 'EG'), P('GMMX', 'RAK', 'Marrakesh', 'MA'),
  P('DAAG', 'ALG', 'Algiers', 'DZ'), P('DTTA', 'TUN', 'Tunis', 'TN'),
  // Middle East
  P('OMAA', 'AUH', 'Abu Dhabi', 'AE'), P('OMSJ', 'SHJ', 'Sharjah', 'AE'), P('OMDW', 'DWC', 'Dubai', 'AE'),
  P('OERK', 'RUH', 'Riyadh', 'SA'), P('OEJN', 'JED', 'Jeddah', 'SA'), P('OEMA', 'MED', 'Medina', 'SA'), P('OEDF', 'DMM', 'Dammam', 'SA'),
  P('OKKK', 'KWI', 'Kuwait City', 'KW'), P('OBBI', 'BAH', 'Manama', 'BH'), P('OOMS', 'MCT', 'Muscat', 'OM'),
  P('OJAI', 'AMM', 'Amman', 'JO'), P('OLBA', 'BEY', 'Beirut', 'LB'), P('LLBG', 'TLV', 'Tel Aviv', 'IL'),
  // Europe
  P('EGKK', 'LGW', 'London', 'GB'), P('EGSS', 'STN', 'London', 'GB'), P('EGCC', 'MAN', 'Manchester', 'GB'), P('EGBB', 'BHX', 'Birmingham', 'GB'),
  P('LFPO', 'ORY', 'Paris', 'FR'), P('LFMN', 'NCE', 'Nice', 'FR'), P('LFML', 'MRS', 'Marseille', 'FR'), P('LFLL', 'LYS', 'Lyon', 'FR'),
  P('EDDM', 'MUC', 'Munich', 'DE'), P('EDDB', 'BER', 'Berlin', 'DE'), P('EDDH', 'HAM', 'Hamburg', 'DE'), P('EDDL', 'DUS', 'Düsseldorf', 'DE'),
  P('LSZH', 'ZRH', 'Zurich', 'CH'), P('LSGG', 'GVA', 'Geneva', 'CH'), P('LOWW', 'VIE', 'Vienna', 'AT'),
  P('LIRF', 'FCO', 'Rome', 'IT'), P('LIMC', 'MXP', 'Milan', 'IT'), P('LEMD', 'MAD', 'Madrid', 'ES'), P('LEBL', 'BCN', 'Barcelona', 'ES'),
  P('LPPT', 'LIS', 'Lisbon', 'PT'), P('EKCH', 'CPH', 'Copenhagen', 'DK'), P('ESSA', 'ARN', 'Stockholm', 'SE'), P('ENGM', 'OSL', 'Oslo', 'NO'),
  P('EFHK', 'HEL', 'Helsinki', 'FI'), P('EIDW', 'DUB', 'Dublin', 'IE'), P('LGAV', 'ATH', 'Athens', 'GR'),
  P('LTFJ', 'SAW', 'Istanbul', 'TR'), P('LTAC', 'ESB', 'Ankara', 'TR'), P('LTAI', 'AYT', 'Antalya', 'TR'),
  P('LKPR', 'PRG', 'Prague', 'CZ'), P('EPWA', 'WAW', 'Warsaw', 'PL'), P('LHBP', 'BUD', 'Budapest', 'HU'), P('LEPA', 'PMI', 'Palma de Mallorca', 'ES'),
  // Asia
  P('VABB', 'BOM', 'Mumbai', 'IN'), P('VOBL', 'BLR', 'Bengaluru', 'IN'), P('VOMM', 'MAA', 'Chennai', 'IN'), P('VOHS', 'HYD', 'Hyderabad', 'IN'),
  P('OPKC', 'KHI', 'Karachi', 'PK'), P('OPLA', 'LHE', 'Lahore', 'PK'), P('OPIS', 'ISB', 'Islamabad', 'PK'),
  P('VHHH', 'HKG', 'Hong Kong', 'HK'), P('ZSPD', 'PVG', 'Shanghai', 'CN'), P('ZGGG', 'CAN', 'Guangzhou', 'CN'), P('ZBAD', 'PKX', 'Beijing', 'CN'),
  P('WSSS', 'SIN', 'Singapore', 'SG'), P('VTBS', 'BKK', 'Bangkok', 'TH'), P('WMKK', 'KUL', 'Kuala Lumpur', 'MY'),
  P('RJTT', 'HND', 'Tokyo', 'JP'), P('RJBB', 'KIX', 'Osaka', 'JP'), P('VCBI', 'CMB', 'Colombo', 'LK'), P('VRMM', 'MLE', 'Malé', 'MV'),
  P('VNKT', 'KTM', 'Kathmandu', 'NP'), P('VGHS', 'DAC', 'Dhaka', 'BD'),
  // Americas
  P('KIAD', 'IAD', 'Washington', 'US'), P('KEWR', 'EWR', 'Newark', 'US'), P('KATL', 'ATL', 'Atlanta', 'US'), P('KORD', 'ORD', 'Chicago', 'US'),
  P('KLAX', 'LAX', 'Los Angeles', 'US'), P('KMIA', 'MIA', 'Miami', 'US'), P('KIAH', 'IAH', 'Houston', 'US'), P('KDFW', 'DFW', 'Dallas', 'US'),
  P('KBOS', 'BOS', 'Boston', 'US'), P('KSFO', 'SFO', 'San Francisco', 'US'), P('KLGA', 'LGA', 'New York', 'US'),
  P('CYUL', 'YUL', 'Montreal', 'CA'), P('CYVR', 'YVR', 'Vancouver', 'CA'), P('CYOW', 'YOW', 'Ottawa', 'CA'),
  P('SBGL', 'GIG', 'Rio de Janeiro', 'BR'), P('SBBR', 'BSB', 'Brasília', 'BR'), P('MMMX', 'MEX', 'Mexico City', 'MX'),
  // Oceania
  P('YMML', 'MEL', 'Melbourne', 'AU'), P('YBBN', 'BNE', 'Brisbane', 'AU'), P('YPPH', 'PER', 'Perth', 'AU'),
  P('NZWN', 'WLG', 'Wellington', 'NZ'), P('NZCH', 'CHC', 'Christchurch', 'NZ'),
]

/**
 * ICAO airline designators. The first three letters of a callsign ("RWD464") name the operator;
 * only designators we are sure of are here.
 */
export const AIRLINES: Record<string, string> = {
  // Africa
  RWD: 'RwandAir', KQA: 'Kenya Airways', ETH: 'Ethiopian Airlines', UGD: 'Uganda Airlines', ATC: 'Air Tanzania',
  PRF: 'Precision Air', JMA: 'Jambojet', SAA: 'South African Airways', LNK: 'Airlink', SFR: 'FlySafair',
  AZW: 'Air Zimbabwe', BOT: 'Air Botswana', MAU: 'Air Mauritius', SEY: 'Air Seychelles', DTA: 'TAAG Angola Airlines',
  MSR: 'EgyptAir', MSC: 'Air Cairo', NIA: 'Nile Air', RAM: 'Royal Air Maroc', MAC: 'Air Arabia Maroc',
  DAH: 'Air Algérie', TAR: 'Tunisair', APK: 'Air Peace', ARA: 'Arik Air', AFW: 'Africa World Airlines',
  VRE: "Air Côte d'Ivoire", ACP: 'Astral Aviation',
  // Middle East
  QTR: 'Qatar Airways', UAE: 'Emirates', ETD: 'Etihad Airways', FDB: 'flydubai', ABY: 'Air Arabia', SVA: 'Saudia',
  KNE: 'flynas', GFA: 'Gulf Air', OMA: 'Oman Air', KAC: 'Kuwait Airways', JZR: 'Jazeera Airways',
  RJA: 'Royal Jordanian', MEA: 'Middle East Airlines',
  // Europe
  THY: 'Turkish Airlines', PGT: 'Pegasus Airlines', SXS: 'SunExpress', KLM: 'KLM', AFR: 'Air France', BEL: 'Brussels Airlines',
  BAW: 'British Airways', VIR: 'Virgin Atlantic', EZY: 'easyJet', RYR: 'Ryanair', WZZ: 'Wizz Air', DLH: 'Lufthansa',
  EWG: 'Eurowings', CFG: 'Condor', SWR: 'Swiss', AUA: 'Austrian Airlines', IBE: 'Iberia', VLG: 'Vueling', AEA: 'Air Europa',
  TAP: 'TAP Air Portugal', ITY: 'ITA Airways', SAS: 'SAS', FIN: 'Finnair', EIN: 'Aer Lingus', TRA: 'Transavia', TVF: 'Transavia France',
  // Asia and Oceania
  AIC: 'Air India', IGO: 'IndiGo', SIA: 'Singapore Airlines', CPA: 'Cathay Pacific', CCA: 'Air China', CES: 'China Eastern',
  CSN: 'China Southern', JAL: 'Japan Airlines', ANA: 'All Nippon Airways', KAL: 'Korean Air', AAR: 'Asiana Airlines',
  QFA: 'Qantas', ANZ: 'Air New Zealand', VOZ: 'Virgin Australia',
  // Americas
  UAL: 'United Airlines', AAL: 'American Airlines', DAL: 'Delta Air Lines', SWA: 'Southwest Airlines', JBU: 'JetBlue',
  ASA: 'Alaska Airlines', ACA: 'Air Canada', WJA: 'WestJet', TSC: 'Air Transat', TAM: 'LATAM Brasil', AZU: 'Azul', GLO: 'GOL',
  // Cargo
  FDX: 'FedEx', UPS: 'UPS Airlines', CLX: 'Cargolux', GTI: 'Atlas Air', CKS: 'Kalitta Air', DHK: 'DHL Air', BCS: 'European Air Transport (DHL)',
}

const byIcao = new Map<string, Place>([...PLACES.map((p) => [p.icao, p] as const), ...AIRPORTS.map((a) => [a.icao, a] as const)])
const byIata = new Map<string, Place>([...PLACES.map((p) => [p.iata!, p] as const), ...AIRPORTS.map((a) => [a.iata!, a] as const)])

export const airportFor = (icao: string | undefined) => AIRPORTS.find((a) => a.icao === (icao ?? '').toUpperCase()) ?? null
export const airportByIata = (iata: string | undefined) => AIRPORTS.find((a) => a.iata === (iata ?? '').toUpperCase()) ?? null

/** The other end of a flight, as the page shows it. Null when we cannot name it. */
export function placeFor(icao: string | null | undefined): Place | null {
  const p = icao ? byIcao.get(icao.toUpperCase()) : undefined
  return p ? { icao: p.icao, iata: p.iata, city: p.city, country: p.country } : null
}
export const placeByIata = (iata: string | null | undefined) => (iata ? byIata.get(iata.toUpperCase()) ?? null : null)

/** "RWD464 " → RwandAir. Three letters then a digit: registrations ("5YKQA", "GABCD") never match. */
export function airlineFor(callsign: string | null | undefined): { icao: string; name: string } | null {
  const m = /^([A-Z]{3})\d/.exec((callsign ?? '').trim().toUpperCase())
  if (!m) return null
  const name = AIRLINES[m[1]]
  return name ? { icao: m[1], name } : null
}

/** The airport as the API contract shows it (no elevation, no edition). */
export const publicAirport = ({ elev: _e, edition: _d, ...a }: KnownAirport): Airport => a

/** Editions with no airport here (other than the international one), so a new edition is not forgotten. */
export const editionsWithoutAirport = () => COUNTRIES.filter((c) => c.code !== 'INT' && !AIRPORTS.some((a) => a.edition === c.code)).map((c) => c.code)
