/**
 * The airports and airlines the Flights page knows. Static and checked by hand.
 *
 *   AIRPORTS   boards the site can show: the main international airport of each country edition
 *              (src/data/geo.ts, marked with its edition), the regional hubs readers fly through,
 *              and the other commercial airports of the edition countries. Kigali first.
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
  // The other commercial airports of the edition countries, so "the airport nearest you" means
  // something outside the capital. None of these is fetched until a reader opens it (engine.ts).
  A('HRZA', 'KME', 'Kamembe Airport', 'Kamembe', 'RW', -2.4622, 28.9079, 1491, 'Africa/Kigali'),
  A('HKMO', 'MBA', 'Moi International Airport', 'Mombasa', 'KE', -4.0348, 39.5942, 61, 'Africa/Nairobi'),
  A('HKKI', 'KIS', 'Kisumu International Airport', 'Kisumu', 'KE', -0.0861, 34.7289, 1157, 'Africa/Nairobi'),
  A('HKEL', 'EDL', 'Eldoret International Airport', 'Eldoret', 'KE', 0.4045, 35.2389, 2116, 'Africa/Nairobi'),
  A('HTKJ', 'JRO', 'Kilimanjaro International Airport', 'Kilimanjaro', 'TZ', -3.4294, 37.0745, 894, 'Africa/Dar_es_Salaam'),
  A('HTZA', 'ZNZ', 'Abeid Amani Karume International Airport', 'Zanzibar', 'TZ', -6.222, 39.2249, 16, 'Africa/Dar_es_Salaam'),
  A('HTMW', 'MWZ', 'Mwanza Airport', 'Mwanza', 'TZ', -2.4445, 32.9327, 1147, 'Africa/Dar_es_Salaam'),
  A('FZNA', 'GOM', 'Goma International Airport', 'Goma', 'CD', -1.6708, 29.2385, 1528, 'Africa/Lubumbashi'),
  A('FZQA', 'FBM', 'Lubumbashi International Airport', 'Lubumbashi', 'CD', -11.5913, 27.5309, 1309, 'Africa/Lubumbashi'),
  A('FZIC', 'FKI', 'Bangoka International Airport', 'Kisangani', 'CD', 0.4817, 25.338, 432, 'Africa/Lubumbashi'),
  A('HADR', 'DIR', 'Dire Dawa International Airport', 'Dire Dawa', 'ET', 9.6247, 41.8542, 1167, 'Africa/Addis_Ababa'),
  A('HABD', 'BJR', 'Bahir Dar Airport', 'Bahir Dar', 'ET', 11.6081, 37.3216, 1821, 'Africa/Addis_Ababa'),
  A('HAMK', 'MQX', 'Alula Aba Nega Airport', 'Mekelle', 'ET', 13.4674, 39.5335, 2257, 'Africa/Addis_Ababa'),
  A('HEGN', 'HRG', 'Hurghada International Airport', 'Hurghada', 'EG', 27.1783, 33.7994, 16, 'Africa/Cairo'),
  A('HESH', 'SSH', 'Sharm el-Sheikh International Airport', 'Sharm el-Sheikh', 'EG', 27.9773, 34.395, 44, 'Africa/Cairo'),
  A('HEBA', 'HBE', 'Borg El Arab International Airport', 'Alexandria', 'EG', 30.9177, 29.6964, 54, 'Africa/Cairo'),
  A('HELX', 'LXR', 'Luxor International Airport', 'Luxor', 'EG', 25.671, 32.7066, 90, 'Africa/Cairo'),
  A('HESN', 'ASW', 'Aswan International Airport', 'Aswan', 'EG', 23.9644, 32.82, 200, 'Africa/Cairo'),
  A('GMMX', 'RAK', 'Marrakesh Menara Airport', 'Marrakesh', 'MA', 31.6069, -8.0363, 471, 'Africa/Casablanca'),
  A('GMME', 'RBA', 'Rabat-Salé Airport', 'Rabat', 'MA', 34.0515, -6.7515, 84, 'Africa/Casablanca'),
  A('GMTT', 'TNG', 'Tangier Ibn Battouta Airport', 'Tangier', 'MA', 35.7269, -5.9169, 19, 'Africa/Casablanca'),
  A('GMAD', 'AGA', 'Agadir Al Massira Airport', 'Agadir', 'MA', 30.325, -9.4131, 76, 'Africa/Casablanca'),
  A('GMFF', 'FEZ', 'Fès-Saïs Airport', 'Fez', 'MA', 33.9273, -4.978, 579, 'Africa/Casablanca'),
  A('DNAA', 'ABV', 'Nnamdi Azikiwe International Airport', 'Abuja', 'NG', 9.0068, 7.2632, 342, 'Africa/Lagos'),
  A('DNPO', 'PHC', 'Port Harcourt International Airport', 'Port Harcourt', 'NG', 5.0155, 6.9496, 27, 'Africa/Lagos'),
  A('DNKN', 'KAN', 'Mallam Aminu Kano International Airport', 'Kano', 'NG', 12.0476, 8.5246, 476, 'Africa/Lagos'),
  A('DNEN', 'ENU', 'Akanu Ibiam International Airport', 'Enugu', 'NG', 6.4743, 7.562, 142, 'Africa/Lagos'),
  A('DGSI', 'KMS', 'Kumasi Airport', 'Kumasi', 'GH', 6.7146, -1.5908, 287, 'Africa/Accra'),
  A('DGLE', 'TML', 'Tamale Airport', 'Tamale', 'GH', 9.5572, -0.8632, 169, 'Africa/Accra'),
  A('DIBK', 'BYK', 'Bouaké Airport', 'Bouaké', 'CI', 7.7388, -5.0737, 376, 'Africa/Abidjan'),
  A('FKYS', 'NSI', 'Yaoundé Nsimalen International Airport', 'Yaoundé', 'CM', 3.7226, 11.5533, 694, 'Africa/Douala'),
  A('FKKR', 'GOU', 'Garoua International Airport', 'Garoua', 'CM', 9.3359, 13.3701, 242, 'Africa/Douala'),
  A('FKKA', 'MVR', 'Maroua Salak Airport', 'Maroua', 'CM', 10.4514, 14.2574, 423, 'Africa/Douala'),
  A('FACT', 'CPT', 'Cape Town International Airport', 'Cape Town', 'ZA', -33.9648, 18.6017, 46, 'Africa/Johannesburg'),
  A('FALE', 'DUR', 'King Shaka International Airport', 'Durban', 'ZA', -29.6144, 31.1197, 90, 'Africa/Johannesburg'),
  A('FAPE', 'PLZ', 'Chief Dawid Stuurman International Airport', 'Gqeberha', 'ZA', -33.9849, 25.6173, 69, 'Africa/Johannesburg'),
  A('FABL', 'BFN', 'Bram Fischer International Airport', 'Bloemfontein', 'ZA', -29.0927, 26.3024, 1359, 'Africa/Johannesburg'),
  A('FVFA', 'VFA', 'Victoria Falls Airport', 'Victoria Falls', 'ZW', -18.0959, 25.839, 1067, 'Africa/Harare'),
  A('EGKK', 'LGW', 'London Gatwick Airport', 'London Gatwick', 'GB', 51.1481, -0.1903, 62, 'Europe/London'),
  A('EGSS', 'STN', 'London Stansted Airport', 'London Stansted', 'GB', 51.885, 0.235, 106, 'Europe/London'),
  A('EGCC', 'MAN', 'Manchester Airport', 'Manchester', 'GB', 53.3537, -2.275, 78, 'Europe/London'),
  A('EGBB', 'BHX', 'Birmingham Airport', 'Birmingham', 'GB', 52.4539, -1.748, 100, 'Europe/London'),
  A('EGPH', 'EDI', 'Edinburgh Airport', 'Edinburgh', 'GB', 55.95, -3.3725, 41, 'Europe/London'),
  A('LFPO', 'ORY', 'Paris Orly Airport', 'Paris Orly', 'FR', 48.7233, 2.3794, 89, 'Europe/Paris'),
  A('LFMN', 'NCE', "Nice Côte d'Azur Airport", 'Nice', 'FR', 43.6584, 7.2159, 4, 'Europe/Paris'),
  A('LFLL', 'LYS', 'Lyon-Saint Exupéry Airport', 'Lyon', 'FR', 45.7256, 5.0811, 250, 'Europe/Paris'),
  A('LFML', 'MRS', 'Marseille Provence Airport', 'Marseille', 'FR', 43.4393, 5.2214, 21, 'Europe/Paris'),
  A('LFBO', 'TLS', 'Toulouse-Blagnac Airport', 'Toulouse', 'FR', 43.6291, 1.3638, 152, 'Europe/Paris'),
  A('EDDM', 'MUC', 'Munich Airport', 'Munich', 'DE', 48.3538, 11.7861, 453, 'Europe/Berlin'),
  A('EDDB', 'BER', 'Berlin Brandenburg Airport', 'Berlin', 'DE', 52.3667, 13.5033, 48, 'Europe/Berlin'),
  A('EDDH', 'HAM', 'Hamburg Airport', 'Hamburg', 'DE', 53.6304, 9.9882, 16, 'Europe/Berlin'),
  A('EDDL', 'DUS', 'Düsseldorf Airport', 'Düsseldorf', 'DE', 51.2895, 6.7668, 45, 'Europe/Berlin'),
  A('LTFJ', 'SAW', 'Istanbul Sabiha Gökçen International Airport', 'Istanbul Sabiha Gökçen', 'TR', 40.8986, 29.3092, 95, 'Europe/Istanbul'),
  A('LTAC', 'ESB', 'Ankara Esenboğa Airport', 'Ankara', 'TR', 40.1281, 32.9951, 953, 'Europe/Istanbul'),
  A('LTAI', 'AYT', 'Antalya Airport', 'Antalya', 'TR', 36.8987, 30.8005, 54, 'Europe/Istanbul'),
  A('LTBJ', 'ADB', 'İzmir Adnan Menderes Airport', 'İzmir', 'TR', 38.2924, 27.157, 126, 'Europe/Istanbul'),
  A('KLAX', 'LAX', 'Los Angeles International Airport', 'Los Angeles', 'US', 33.9416, -118.4085, 38, 'America/Los_Angeles'),
  A('KORD', 'ORD', "Chicago O'Hare International Airport", 'Chicago', 'US', 41.9742, -87.9073, 204, 'America/Chicago'),
  A('KATL', 'ATL', 'Hartsfield-Jackson Atlanta International Airport', 'Atlanta', 'US', 33.6407, -84.4277, 313, 'America/New_York'),
  A('KDFW', 'DFW', 'Dallas Fort Worth International Airport', 'Dallas', 'US', 32.8998, -97.0403, 185, 'America/Chicago'),
  A('KIAD', 'IAD', 'Washington Dulles International Airport', 'Washington', 'US', 38.9531, -77.4565, 95, 'America/New_York'),
  A('KSFO', 'SFO', 'San Francisco International Airport', 'San Francisco', 'US', 37.6213, -122.379, 4, 'America/Los_Angeles'),
  A('KMIA', 'MIA', 'Miami International Airport', 'Miami', 'US', 25.7959, -80.287, 3, 'America/New_York'),
  A('KIAH', 'IAH', 'George Bush Intercontinental Airport', 'Houston', 'US', 29.9902, -95.3368, 30, 'America/Chicago'),
  A('KBOS', 'BOS', 'Boston Logan International Airport', 'Boston', 'US', 42.3656, -71.0096, 6, 'America/New_York'),
  A('KSEA', 'SEA', 'Seattle-Tacoma International Airport', 'Seattle', 'US', 47.4502, -122.3088, 132, 'America/Los_Angeles'),
  A('KDEN', 'DEN', 'Denver International Airport', 'Denver', 'US', 39.8561, -104.6737, 1656, 'America/Denver'),
  A('CYUL', 'YUL', 'Montréal-Trudeau International Airport', 'Montreal', 'CA', 45.4706, -73.7408, 36, 'America/Toronto'),
  A('CYVR', 'YVR', 'Vancouver International Airport', 'Vancouver', 'CA', 49.1947, -123.1792, 4, 'America/Vancouver'),
  A('CYOW', 'YOW', 'Ottawa Macdonald-Cartier International Airport', 'Ottawa', 'CA', 45.3225, -75.6692, 114, 'America/Toronto'),
  A('CYYC', 'YYC', 'Calgary International Airport', 'Calgary', 'CA', 51.1215, -114.0076, 1084, 'America/Edmonton'),
  A('SBGL', 'GIG', 'Rio de Janeiro/Galeão International Airport', 'Rio de Janeiro', 'BR', -22.81, -43.2506, 9, 'America/Sao_Paulo'),
  A('SBBR', 'BSB', 'Brasília International Airport', 'Brasília', 'BR', -15.8692, -47.9208, 1066, 'America/Sao_Paulo'),
  A('VABB', 'BOM', 'Chhatrapati Shivaji Maharaj International Airport', 'Mumbai', 'IN', 19.0896, 72.8656, 11, 'Asia/Kolkata'),
  A('VOBL', 'BLR', 'Kempegowda International Airport', 'Bengaluru', 'IN', 13.1986, 77.7066, 915, 'Asia/Kolkata'),
  A('VOMM', 'MAA', 'Chennai International Airport', 'Chennai', 'IN', 12.9941, 80.1709, 16, 'Asia/Kolkata'),
  A('VOHS', 'HYD', 'Rajiv Gandhi International Airport', 'Hyderabad', 'IN', 17.2403, 78.4294, 617, 'Asia/Kolkata'),
  A('VECC', 'CCU', 'Netaji Subhas Chandra Bose International Airport', 'Kolkata', 'IN', 22.6547, 88.4467, 5, 'Asia/Kolkata'),
  A('ZSPD', 'PVG', 'Shanghai Pudong International Airport', 'Shanghai', 'CN', 31.1443, 121.8083, 4, 'Asia/Shanghai'),
  A('ZGGG', 'CAN', 'Guangzhou Baiyun International Airport', 'Guangzhou', 'CN', 23.3924, 113.2988, 15, 'Asia/Shanghai'),
  A('ZGSZ', 'SZX', "Shenzhen Bao'an International Airport", 'Shenzhen', 'CN', 22.6393, 113.8107, 4, 'Asia/Shanghai'),
  A('RJTT', 'HND', 'Tokyo Haneda Airport', 'Tokyo Haneda', 'JP', 35.5494, 139.7798, 6, 'Asia/Tokyo'),
  A('RJBB', 'KIX', 'Kansai International Airport', 'Osaka', 'JP', 34.432, 135.2304, 5, 'Asia/Tokyo'),
  A('RKSS', 'GMP', 'Gimpo International Airport', 'Seoul Gimpo', 'KR', 37.5583, 126.7906, 18, 'Asia/Seoul'),
  A('RKPK', 'PUS', 'Gimhae International Airport', 'Busan', 'KR', 35.1795, 128.9382, 2, 'Asia/Seoul'),
  A('RKPC', 'CJU', 'Jeju International Airport', 'Jeju', 'KR', 33.5113, 126.493, 36, 'Asia/Seoul'),
  A('OMAA', 'AUH', 'Zayed International Airport', 'Abu Dhabi', 'AE', 24.433, 54.6511, 27, 'Asia/Dubai'),
  A('OMSJ', 'SHJ', 'Sharjah International Airport', 'Sharjah', 'AE', 25.3286, 55.5172, 34, 'Asia/Dubai'),
  A('YMML', 'MEL', 'Melbourne Airport', 'Melbourne', 'AU', -37.669, 144.841, 132, 'Australia/Melbourne'),
  A('YBBN', 'BNE', 'Brisbane Airport', 'Brisbane', 'AU', -27.3842, 153.1175, 4, 'Australia/Brisbane'),
  A('YPPH', 'PER', 'Perth Airport', 'Perth', 'AU', -31.9403, 115.9669, 20, 'Australia/Perth'),
  A('YPAD', 'ADL', 'Adelaide Airport', 'Adelaide', 'AU', -34.945, 138.5306, 6, 'Australia/Adelaide'),
  A('NZWN', 'WLG', 'Wellington Airport', 'Wellington', 'NZ', -41.3272, 174.8053, 12, 'Pacific/Auckland'),
  A('NZCH', 'CHC', 'Christchurch Airport', 'Christchurch', 'NZ', -43.4894, 172.5322, 37, 'Pacific/Auckland'),
  A('NZQN', 'ZQN', 'Queenstown Airport', 'Queenstown', 'NZ', -45.0211, 168.7392, 357, 'Pacific/Auckland'),
]

const P = (icao: string, iata: string, city: string, country: string): Place => ({ icao, iata, city, country })

export const PLACES: Place[] = [
  // East and Central Africa
  P('HDAM', 'JIB', 'Djibouti', 'DJ'), P('HCMM', 'MGQ', 'Mogadishu', 'SO'),
  P('FMMI', 'TNR', 'Antananarivo', 'MG'), P('FIMP', 'MRU', 'Mauritius', 'MU'), P('FSIA', 'SEZ', 'Mahé', 'SC'),
  // Southern Africa
  P('FQMA', 'MPM', 'Maputo', 'MZ'),
  P('FLKK', 'LUN', 'Lusaka', 'ZM'), P('FWKI', 'LLW', 'Lilongwe', 'MW'), P('FBSK', 'GBE', 'Gaborone', 'BW'),
  P('FYWH', 'WDH', 'Windhoek', 'NA'), P('FNLU', 'LAD', 'Luanda', 'AO'),
  // West Africa
  P('FOOL', 'LBV', 'Libreville', 'GA'), P('FCBB', 'BZV', 'Brazzaville', 'CG'),
  P('DBBB', 'COO', 'Cotonou', 'BJ'), P('DXXX', 'LFW', 'Lomé', 'TG'), P('DFFD', 'OUA', 'Ouagadougou', 'BF'),
  P('GABS', 'BKO', 'Bamako', 'ML'), P('GUCY', 'CKY', 'Conakry', 'GN'), P('GLRB', 'ROB', 'Monrovia', 'LR'),
  P('GFLL', 'FNA', 'Freetown', 'SL'), P('GBYD', 'BJL', 'Banjul', 'GM'), P('DRRN', 'NIM', 'Niamey', 'NE'),
  P('FTTJ', 'NDJ', "N'Djamena", 'TD'),
  // North Africa
  P('DAAG', 'ALG', 'Algiers', 'DZ'), P('DTTA', 'TUN', 'Tunis', 'TN'),
  // Middle East
  P('OMDW', 'DWC', 'Dubai', 'AE'),
  P('OERK', 'RUH', 'Riyadh', 'SA'), P('OEJN', 'JED', 'Jeddah', 'SA'), P('OEMA', 'MED', 'Medina', 'SA'), P('OEDF', 'DMM', 'Dammam', 'SA'),
  P('OKKK', 'KWI', 'Kuwait City', 'KW'), P('OBBI', 'BAH', 'Manama', 'BH'), P('OOMS', 'MCT', 'Muscat', 'OM'),
  P('OJAI', 'AMM', 'Amman', 'JO'), P('OLBA', 'BEY', 'Beirut', 'LB'), P('LLBG', 'TLV', 'Tel Aviv', 'IL'),
  // Europe
  P('LSZH', 'ZRH', 'Zurich', 'CH'), P('LSGG', 'GVA', 'Geneva', 'CH'), P('LOWW', 'VIE', 'Vienna', 'AT'),
  P('LIRF', 'FCO', 'Rome', 'IT'), P('LIMC', 'MXP', 'Milan', 'IT'), P('LEMD', 'MAD', 'Madrid', 'ES'), P('LEBL', 'BCN', 'Barcelona', 'ES'),
  P('LPPT', 'LIS', 'Lisbon', 'PT'), P('EKCH', 'CPH', 'Copenhagen', 'DK'), P('ESSA', 'ARN', 'Stockholm', 'SE'), P('ENGM', 'OSL', 'Oslo', 'NO'),
  P('EFHK', 'HEL', 'Helsinki', 'FI'), P('EIDW', 'DUB', 'Dublin', 'IE'), P('LGAV', 'ATH', 'Athens', 'GR'),
  P('LKPR', 'PRG', 'Prague', 'CZ'), P('EPWA', 'WAW', 'Warsaw', 'PL'), P('LHBP', 'BUD', 'Budapest', 'HU'), P('LEPA', 'PMI', 'Palma de Mallorca', 'ES'),
  // Asia
  P('OPKC', 'KHI', 'Karachi', 'PK'), P('OPLA', 'LHE', 'Lahore', 'PK'), P('OPIS', 'ISB', 'Islamabad', 'PK'),
  P('VHHH', 'HKG', 'Hong Kong', 'HK'), P('ZBAD', 'PKX', 'Beijing', 'CN'),
  P('WSSS', 'SIN', 'Singapore', 'SG'), P('VTBS', 'BKK', 'Bangkok', 'TH'), P('WMKK', 'KUL', 'Kuala Lumpur', 'MY'),
  P('VCBI', 'CMB', 'Colombo', 'LK'), P('VRMM', 'MLE', 'Malé', 'MV'),
  P('VNKT', 'KTM', 'Kathmandu', 'NP'), P('VGHS', 'DAC', 'Dhaka', 'BD'),
  // Americas
  P('KEWR', 'EWR', 'Newark', 'US'),
  P('KLGA', 'LGA', 'New York', 'US'),
  P('MMMX', 'MEX', 'Mexico City', 'MX'),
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
