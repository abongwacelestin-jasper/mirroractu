/**
 * Parts of the site that only appear when the owner switches them on at build time.
 *
 *   VITE_HOUSE_ADS=true      house adverts and the advertiser offers pages (/offers). Leave it
 *                            off until there are real, signed advertisers in src/data/offers.ts.
 *                            Google AdSense slots (see lib/google.ts) do not need it.
 *   VITE_PARTNER_PROMO=true  the partner promotion popup (src/data/partner.ts). Only for a real,
 *                            paid partnership.
 *
 * Both are on in demo mode (development, or VITE_DEMO=true) so the layouts can be reviewed,
 * and are labelled as samples there.
 */
import { DEMO } from '@/lib/demo'

export const HOUSE_ADS = DEMO || import.meta.env.VITE_HOUSE_ADS === 'true'
/** The advertiser offers pages and enquiry form go with the house adverts. */
export const OFFERS = HOUSE_ADS
export const PARTNER_PROMO = DEMO || import.meta.env.VITE_PARTNER_PROMO === 'true'
