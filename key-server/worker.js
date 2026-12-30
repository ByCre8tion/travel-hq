// Tripsextant key server: a Cloudflare Worker that keeps your API keys secret.
//
// The app never sees your keys. It sends a small request here with your passcode,
// this Worker adds the right key and asks Google Maps, Viator or FlightAware,
// then sends back only what the app needs.
//
// Secrets (add them in Cloudflare under Settings > Variables and Secrets, never in this file):
//   APP_TOKEN    the passcode you also type into Tripsextant (required)
//   GOOGLE_KEY   Google Maps Platform server key. Allow only "Places API (New)" and
//                "Routes API" on it (optional)
//   MAPS_BROWSER_KEY  a second Google key for the map itself. Lock it to your website
//                (HTTP referrer https://bycre8tion.github.io/*) and to "Maps JavaScript API"
//                only. The app needs it in the browser, so it is not a real secret, but
//                keeping it here keeps it out of the public code (optional)
//   VIATOR_KEY   Viator Partner API key (optional)
//   AEROAPI_KEY  FlightAware AeroAPI key (optional)
//   SERPAPI_KEY  SerpApi key for flight prices from Google Flights (optional)
//   UNSPLASH_KEY    Unsplash Access Key, for better photos (optional)
//   TICKETMASTER_KEY  Ticketmaster Consumer Key, for events during a trip (optional)
//   TRAVELBUDDY_KEY RapidAPI key with the Travel Buddy "Visa Requirement" plan (optional)
//   MAIL_TOKEN      a long random text that your email service (CloudMailin) sends along, so only
//                   it can drop off forwarded booking emails here (optional)
//   MAIL_ADDRESS    the address you forward bookings to, so the app can show it (optional)
//   PLAID_CLIENT_ID, PLAID_SECRET  Plaid keys for bank and card transactions (optional)
//   BANK_KEY     a long random passphrase that locks each bank connection before it is
//                sent to your browser. Needed with the Plaid keys. If it changes, connect
//                your banks again.
// Optional plain variables:
//   ALLOWED_ORIGINS  sites allowed to call this Worker, comma-separated.
//                    Default: https://bycre8tion.github.io
//   VIATOR_BASE      https://api.sandbox.viator.com/partner to use Viator's test data
//   PLAID_ENV        production to use your real banks. Anything else uses Plaid's sandbox.
//   PLAID_REDIRECT_URI  only for banks that sign in on their own site from a phone:
//                    https://bycre8tion.github.io/travel-hq/ (add it in Plaid's dashboard too)
// Storage (Settings > Bindings):
//   DB           a D1 database, for shared bill splitting and forwarded emails (optional)

const DEFAULT_ORIGINS = 'https://bycre8tion.github.io';
const GOOGLE = 'https://places.googleapis.com/v1';
const ROUTES_API = 'https://routes.googleapis.com/directions/v2:computeRoutes';
const XOTELO = 'https://data.xotelo.com/api';
const AERO = 'https://aeroapi.flightaware.com/aeroapi';
const VIATOR = 'https://api.viator.com/partner';
const SERP = 'https://serpapi.com/search.json';
const UNSPLASH = 'https://api.unsplash.com';
const TICKETS = 'https://app.ticketmaster.com/discovery/v2/events.json';
const VISA_HOST = 'visa-requirement.p.rapidapi.com';
// The only requests that need no passcode: opening a shared cost group and changing it, where the
// secret in the link is the lock. Making a new group needs the passcode, so strangers can't fill the
// storage. The other /g/ requests are Google Maps, which is paid for, so they always need it.
const OPEN = new Set(['/g/get', '/g/op']);
const VIATOR_CUR = 'AED ARS AUD BRL CAD CHF CLP CNY COP DKK EUR FJD GBP HKD IDR ILS INR ISK JPY KRW MXN MYR NOK NZD PEN PHP PLN SEK SGD THB TRY TWD USD VND ZAR'.split(' ');

export default {
  async fetch(req, env, ctx) {
    // Forwarded emails come from the email service, not from the app, so they have their own lock.
    if (new URL(req.url).pathname.replace(/\/+$/, '') === '/mail/in') return mailIn(req, env);
    const origin = req.headers.get('Origin') || '';
    const allowed = String(env.ALLOWED_ORIGINS || DEFAULT_ORIGINS).split(',').map(s => s.trim()).filter(Boolean);
    const okOrigin = allowed.includes(origin);
    const cors = okOrigin ? {
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, X-App-Token',
      'Access-Control-Max-Age': '86400',
      'Vary': 'Origin',
    } : { 'Vary': 'Origin' };
    const reply = (status, obj) => new Response(JSON.stringify(obj), {
      status,
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...cors },
    });

    if (req.method === 'OPTIONS') return new Response(null, { status: okOrigin ? 204 : 403, headers: cors });
    if (!okOrigin) return reply(403, { error: 'This site is not allowed to use this key server.' });
    if (req.method !== 'POST') return reply(405, { error: 'Use POST.' });
    const open = OPEN.has(new URL(req.url).pathname.replace(/\/+$/, ''));
    if (!open && !env.APP_TOKEN) return reply(503, { error: 'Add an APP_TOKEN secret to this Worker first.' });
    if (!open && !sameText(req.headers.get('X-App-Token') || '', String(env.APP_TOKEN))) return reply(401, { error: 'Wrong passcode.' });
    if (!rateOk(req)) return reply(429, { error: 'Too many requests. Try again in a minute.' });

    let body = {};
    try {
      const text = await req.text();
      if (text.length > 4000) return reply(413, { error: 'Request too large.' });
      body = text ? JSON.parse(text) : {};
      if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error();
    } catch (e) { return reply(400, { error: 'Bad request.' }); }

    const path = new URL(req.url).pathname.replace(/\/+$/, '') || '/';
    const route = ROUTES[path];
    if (!route) return reply(404, { error: 'Unknown request.' });
    try {
      return reply(200, await route(body, env, ctx));
    } catch (e) {
      const status = e && e.status >= 400 && e.status < 600 ? e.status : 502;
      return reply(status, { error: e && e.show ? e.message : 'The service did not answer. Try again later.' });
    }
  },
};

const ROUTES = {
  '/status': async (b, env) => ({
    app: 'tripsextant-keys', v: 1,
    google: !!env.GOOGLE_KEY, viator: !!env.VIATOR_KEY, flights: !!env.AEROAPI_KEY,
    fares: !!env.SERPAPI_KEY, faresDemo: env.SERPAPI_KEY === 'sample', stays: true, groups: hasDb(env),
    photos: !!env.UNSPLASH_KEY, events: !!env.TICKETMASTER_KEY, visa: !!env.TRAVELBUDDY_KEY,
    mail: !!env.MAIL_TOKEN && hasDb(env), mailTo: env.MAIL_TOKEN ? text(env.MAIL_ADDRESS, 120) : '',
    maps: !!(env.MAPS_BROWSER_KEY && env.GOOGLE_KEY),
    bank: !!(env.PLAID_CLIENT_ID && env.PLAID_SECRET && env.BANK_KEY), bankLive: env.PLAID_ENV === 'production',
  }),

  // Plaid: bank and card transactions. You sign in to your bank in Plaid's own window, so
  // this Worker never sees bank passwords. Plaid's access token is locked with BANK_KEY
  // before it leaves here: the browser keeps only a locked copy it can't use on its own.
  '/b/link': async (b, env) => {
    const req = { client_name: 'Tripsextant', language: 'en', country_codes: ['US'], user: { client_user_id: 'tripsextant-owner' } };
    if (b.tok) req.access_token = await unseal(env, b.tok);
    else { req.products = ['transactions']; req.transactions = { days_requested: 730 }; }
    const ru = httpsUrl(env.PLAID_REDIRECT_URI);
    if (ru) req.redirect_uri = ru;
    const r = await plaid(env, '/link/token/create', req);
    if (typeof r.link_token !== 'string' || r.link_token.length > 200) throw fail(502, 'Plaid did not answer. Try again later.');
    return { lt: r.link_token };
  },
  '/b/exchange': async (b, env) => {
    const pt = text(b.pt, 200);
    if (!/^public-[a-z]+-[A-Za-z0-9-]{20,100}$/.test(pt)) throw fail(400, 'Missing the bank sign-in result.');
    const r = await plaid(env, '/item/public_token/exchange', { public_token: pt });
    if (typeof r.access_token !== 'string' || !r.access_token) throw fail(502, 'Plaid did not answer. Try again later.');
    return { item: text(r.item_id, 100), tok: await seal(env, r.access_token) };
  },
  // One page of new, changed and removed transactions since the last sync.
  '/b/sync': async (b, env) => {
    const at = await unseal(env, b.tok);
    const cur = typeof b.cur === 'string' && b.cur.length <= 2000 ? b.cur : '';
    const r = await plaid(env, '/transactions/sync', { access_token: at, count: 250, ...(cur ? { cursor: cur } : {}) });
    const acc = (Array.isArray(r.accounts) ? r.accounts : []).slice(0, 50).map(a => ({ id: text(a.account_id, 100), n: text(a.name || a.official_name, 80), ty: text(a.subtype || a.type, 30) }));
    return {
      add: [...(r.added || []), ...(r.modified || [])].slice(0, 600).map(txn),
      rem: (Array.isArray(r.removed) ? r.removed : []).map(x => text(x && x.transaction_id, 100)).filter(Boolean),
      acc, cur: typeof r.next_cursor === 'string' ? r.next_cursor.slice(0, 2000) : cur, more: !!r.has_more, st: text(r.transactions_update_status, 40),
    };
  },
  '/b/remove': async (b, env) => {
    let at = '';
    try { at = await unseal(env, b.tok); } catch (e) { return { ok: true }; }
    try { await plaid(env, '/item/remove', { access_token: at }); } catch (e) { if (e.status !== 410) throw e; }
    return { ok: true };
  },

  // The browser key for the Google map on the Plan tab. Google only accepts it on your website.
  '/g/mapkey': async (b, env) => {
    const key = need(env.MAPS_BROWSER_KEY, 'The Google map');
    if (!/^[A-Za-z0-9_-]{20,80}$/.test(key)) throw fail(503, 'MAPS_BROWSER_KEY does not look like a Google key.');
    return { key };
  },

  // Google Routes: walking or driving directions through 2 to 12 stops in one request.
  // Plain requests (no live traffic, at most 10 stops in between) bill as "Compute Routes Essentials".
  '/g/route': async (b, env) => {
    const key = need(env.GOOGLE_KEY, 'Google');
    const mode = b.mode === 'walk' ? 'WALK' : b.mode === 'drive' ? 'DRIVE' : '';
    if (!mode) throw fail(400, 'Pick walk or drive.');
    const pts = Array.isArray(b.pts) ? b.pts.map(p => p && [num(p.lat, -90, 90), num(p.lng, -180, 180)]) : [];
    if (pts.length < 2 || pts.length > 12 || pts.some(p => !p || p[0] == null || p[1] == null)) throw fail(400, 'Send 2 to 12 places.');
    const wp = p => ({ location: { latLng: { latitude: p[0], longitude: p[1] } } });
    const req = { origin: wp(pts[0]), destination: wp(pts[pts.length - 1]), travelMode: mode, languageCode: 'en-US', units: b.mi ? 'IMPERIAL' : 'METRIC' };
    if (pts.length > 2) req.intermediates = pts.slice(1, -1).map(wp);
    const mask = 'routes.warnings,routes.legs.duration,routes.legs.distanceMeters,routes.legs.polyline.encodedPolyline,'
      + 'routes.legs.steps.distanceMeters,routes.legs.steps.staticDuration,routes.legs.steps.navigationInstruction';
    let r;
    try {
      r = await call('Google', ROUTES_API, { method: 'POST', headers: { 'X-Goog-Api-Key': key, 'X-Goog-FieldMask': mask, 'Content-Type': 'application/json' }, body: JSON.stringify(req) });
    } catch (e) {
      if (e.status === 502 && /turned down/.test(e.message)) throw fail(502, 'Google turned down the key for directions. Allow "Routes API" on your server key.');
      throw e;
    }
    const rt = Array.isArray(r.routes) ? r.routes[0] : null;
    if (!rt || !Array.isArray(rt.legs) || rt.legs.length !== pts.length - 1) throw fail(404, `Google Maps has no ${mode === 'WALK' ? 'walking' : 'driving'} route here.`);
    const sec = v => { const n = parseFloat(String(v || '0').replace(/s$/, '')); return isFinite(n) && n >= 0 ? Math.round(n) : 0; };
    return {
      warn: (Array.isArray(rt.warnings) ? rt.warnings : []).map(w => text(w, 300)).filter(Boolean).slice(0, 4),
      legs: rt.legs.map(l => ({
        s: sec(l.duration), m: Math.round(+l.distanceMeters || 0),
        poly: l.polyline && typeof l.polyline.encodedPolyline === 'string' && l.polyline.encodedPolyline.length <= 40000 ? l.polyline.encodedPolyline : '',
        steps: (Array.isArray(l.steps) ? l.steps : []).slice(0, 150).map(st => {
          const n = st.navigationInstruction || {};
          return { t: typeof n.instructions === 'string' ? n.instructions.replace(/[\u0000-\u0009\u000b-\u001f]/g, ' ').trim().slice(0, 300) : '', k: text(n.maneuver, 40), m: Math.round(+st.distanceMeters || 0), s: sec(st.staticDuration) };
        }),
      })),
    };
  },

  // Google Places: find a place ID. "IDs only" searches are free and unlimited.
  '/g/find': async (b, env) => {
    const key = need(env.GOOGLE_KEY, 'Google');
    const q = text(b.q, 200);
    if (!q) throw fail(400, 'Missing place name.');
    const req = { textQuery: q, pageSize: 1, languageCode: 'en' };
    const lat = num(b.lat, -90, 90), lng = num(b.lng, -180, 180);
    if (lat != null && lng != null) req.locationBias = { circle: { center: { latitude: lat, longitude: lng }, radius: 20000 } };
    const r = await call('Google', GOOGLE + '/places:searchText', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': key, 'X-Goog-FieldMask': 'places.id' },
      body: JSON.stringify(req),
    });
    const id = r.places && r.places[0] && r.places[0].id;
    return { id: typeof id === 'string' && PLACE_ID.test(id) ? id : '' };
  },

  // Google Places: rating, hours, phone, website and photo names for one place.
  // Not cached: Google's terms only allow keeping the place ID.
  '/g/details': async (b, env) => {
    const key = need(env.GOOGLE_KEY, 'Google');
    const id = String(b.id || '');
    if (!PLACE_ID.test(id)) throw fail(400, 'Bad place ID.');
    const mask = 'id,displayName,rating,userRatingCount,priceLevel,businessStatus,internationalPhoneNumber,websiteUri,googleMapsUri,utcOffsetMinutes,currentOpeningHours.openNow,currentOpeningHours.nextOpenTime,currentOpeningHours.nextCloseTime,currentOpeningHours.weekdayDescriptions,regularOpeningHours.weekdayDescriptions,photos';
    const p = await call('Google', `${GOOGLE}/places/${encodeURIComponent(id)}?languageCode=en`, {
      headers: { 'X-Goog-Api-Key': key, 'X-Goog-FieldMask': mask },
    });
    const oh = p.currentOpeningHours || {}, rh = p.regularOpeningHours || {};
    return {
      name: text(p.displayName && p.displayName.text, 120),
      rating: typeof p.rating === 'number' ? p.rating : null,
      n: typeof p.userRatingCount === 'number' ? p.userRatingCount : 0,
      price: text(p.priceLevel, 40),
      status: text(p.businessStatus, 40),
      open: typeof oh.openNow === 'boolean' ? oh.openNow : null,
      nextOpen: text(oh.nextOpenTime, 40), nextClose: text(oh.nextCloseTime, 40),
      hours: (oh.weekdayDescriptions || rh.weekdayDescriptions || []).slice(0, 7).map(x => text(x, 120)),
      utc: typeof p.utcOffsetMinutes === 'number' ? p.utcOffsetMinutes : null,
      phone: text(p.internationalPhoneNumber, 40),
      web: httpsUrl(p.websiteUri),
      maps: httpsUrl(p.googleMapsUri),
      photos: (p.photos || []).slice(0, 4).filter(x => x && PHOTO.test(x.name || '')).map(x => ({
        name: x.name,
        by: (x.authorAttributions || []).slice(0, 2).map(a => ({ name: text(a.displayName, 80), uri: httpsUrl(a.uri) })),
      })),
    };
  },

  // Google Places: a short-lived image address for one photo (no key in it).
  '/g/photo': async (b, env) => {
    const key = need(env.GOOGLE_KEY, 'Google');
    const name = String(b.name || '');
    if (!PHOTO.test(name)) throw fail(400, 'Bad photo name.');
    const w = Math.round(num(b.w, 100, 1600) || 640);
    const r = await call('Google', `${GOOGLE}/${name}/media?maxWidthPx=${w}&skipHttpRedirect=true`, { headers: { 'X-Goog-Api-Key': key } });
    return { uri: httpsUrl(r.photoUri) };
  },

  // Read a Google Maps link, including short maps.app.goo.gl links, for its name and location.
  '/g/link': async (b) => {
    let u = String(b.u || '').trim().slice(0, 2000);
    for (let hop = 0; hop < 4; hop++) {
      let url; try { url = new URL(u); } catch (e) { throw fail(400, 'That is not a Google Maps link.'); }
      if (url.protocol !== 'https:' || !GMAPS_HOST.test(url.hostname)) throw fail(400, 'That is not a Google Maps link.');
      if (!SHORT_HOST.test(url.hostname)) return readMapsUrl(url);
      const r = await fetch(url.toString(), { redirect: 'manual', headers: { 'User-Agent': 'Mozilla/5.0 (Tripsextant key server)' } });
      const next = r.headers.get('Location');
      if (!next) throw fail(422, 'Could not open that short link.');
      u = new URL(next, url).toString();
    }
    throw fail(422, 'That link redirects too many times.');
  },

  // Viator: the destination ID for a city, so tour searches stay in the right place.
  '/v/dest': async (b, env) => {
    const key = need(env.VIATOR_KEY, 'Viator');
    const q = text(b.q, 120);
    if (!q) throw fail(400, 'Missing city.');
    const r = await viator(env, key, { searchTerm: q, searchTypes: [{ searchType: 'DESTINATIONS', pagination: { start: 1, count: 1 } }], currency: 'USD' });
    const d = r.destinations && r.destinations.results && r.destinations.results[0];
    return d ? { id: String(d.id), name: text(d.name, 120) } : { id: '' };
  },

  // Viator: the top tours and tickets for a thing to do, with "from" prices.
  '/v/search': async (b, env, ctx) => {
    const key = need(env.VIATOR_KEY, 'Viator');
    const q = text(b.q, 160);
    if (!q) throw fail(400, 'Missing name.');
    const cur = VIATOR_CUR.includes(b.cur) ? b.cur : 'USD';
    const dest = /^\d{1,9}$/.test(String(b.dest || '')) ? String(b.dest) : '';
    const req = { searchTerm: q, searchTypes: [{ searchType: 'PRODUCTS', pagination: { start: 1, count: 3 } }], currency: cur };
    if (dest) req.productFiltering = { destination: dest };
    const cacheKey = 'https://cache.tripsextant.invalid/v/search?' + new URLSearchParams({ q, cur, dest });
    const hit = await cacheGet(cacheKey);
    if (hit) return hit;
    const r = await viator(env, key, req);
    const out = {
      cur,
      results: ((r.products && r.products.results) || []).slice(0, 3).map(p => {
        const d = p.duration || {}, pr = p.pricing || {}, rv = p.reviews || {};
        const img = pickImage(p.images);
        return {
          code: text(p.productCode, 30),
          title: text(p.title, 160),
          from: pr.summary && typeof pr.summary.fromPrice === 'number' ? pr.summary.fromPrice : null,
          cur: text(pr.currency, 3) || cur,
          url: viatorUrl(p.productUrl),
          rating: typeof rv.combinedAverageRating === 'number' ? Math.round(rv.combinedAverageRating * 10) / 10 : null,
          n: typeof rv.totalReviews === 'number' ? rv.totalReviews : 0,
          mins: d.fixedDurationInMinutes || d.variableDurationFromMinutes || null,
          minsTo: d.variableDurationToMinutes || null,
          img,
          free: Array.isArray(p.flags) && p.flags.includes('FREE_CANCELLATION'),
        };
      }).filter(x => x.code && x.title && x.url),
    };
    ctx && ctx.waitUntil && ctx.waitUntil(cachePut(cacheKey, out, 86400));
    return out;
  },

  // Flight prices from Google Flights, through SerpApi. One search each time you tap
  // "Compare prices", one more when you pick the flight out and look at flights back.
  '/p/search': async (b, env, ctx) => {
    const q = fareQuery(b, need(env.SERPAPI_KEY, 'Flight prices'));
    q.set('engine', 'google_flights');
    q.set('deep_search', 'true');
    const dep = isoDay(b.dep), ret = b.ret ? isoDay(b.ret) : '';
    if (!dep || (b.ret && (!ret || ret < dep))) throw fail(400, 'Bad dates.');
    q.set('type', ret ? '1' : '2');
    q.set('outbound_date', dep);
    if (ret) q.set('return_date', ret);
    if (b.tok) {
      if (typeof b.tok !== 'string' || !/^[A-Za-z0-9+/=_-]{10,3000}$/.test(b.tok)) throw fail(400, 'Pick the flight out again.');
      q.set('departure_token', b.tok);
    }
    return serp(q, ctx, 1800, r => {
      const ins = r.price_insights || {}, rng = Array.isArray(ins.typical_price_range) ? ins.typical_price_range : [];
      return {
        list: [...(r.best_flights || []).map(x => fare(x, true)), ...(r.other_flights || []).map(x => fare(x, false))].filter(Boolean).slice(0, 60),
        ins: ins.price_level ? { lv: /^(low|typical|high)$/.test(ins.price_level) ? ins.price_level : 'typical', lo: num(rng[0], 0, 1e7), hi: num(rng[1], 0, 1e7) } : null,
      };
    });
  },

  // The cheapest price for each day across up to 70 days, in one search.
  '/p/cal': async (b, env, ctx) => {
    const q = fareQuery(b, need(env.SERPAPI_KEY, 'Flight prices'));
    q.set('engine', 'google_flights_calendar');
    const a = isoDay(b.a), z = isoDay(b.b), n = Math.round(num(b.n, 0, 60) || 0);
    if (!a || !z || z < a || Date.parse(z) - Date.parse(a) > 70 * 864e5) throw fail(400, 'Bad dates.');
    q.set('type', n ? '1' : '2');
    q.set('date_range_start', a);
    q.set('date_range_end', z);
    if (n) q.set('round_trip_days', String(n));
    return serp(q, ctx, 10800, r => ({
      days: (Array.isArray(r.prices) ? r.prices : []).map(x => ({ d: isoDay(x && x.outbound_date), p: num(x && x.price, 1, 1e7) })).filter(x => x.d && x.p).slice(0, 80),
    }));
  },

  // Who sells this exact flight, and for how much: the airline and every agency Google knows.
  '/p/sellers': async (b, env, ctx) => {
    const q = fareQuery(b, need(env.SERPAPI_KEY, 'Flight prices'));
    const dep = isoDay(b.dep), ret = b.ret ? isoDay(b.ret) : '';
    if (!dep || typeof b.bt !== 'string' || !/^[A-Za-z0-9+/=_-]{10,3000}$/.test(b.bt)) throw fail(400, 'Pick the flight again.');
    q.set('engine', 'google_flights'); q.set('type', ret ? '1' : '2'); q.set('outbound_date', dep); if (ret) q.set('return_date', ret); q.set('booking_token', b.bt);
    return serp(q, ctx, 900, r => ({
      list: (Array.isArray(r.booking_options) ? r.booking_options : []).map(x => {
        const t = (x && x.together) || {}, rq = t.booking_request || {}, u = httpsUrl(rq.url);
        return { s: text(t.book_with, 60), air: !!t.airline, t: text(t.option_title, 60), p: num(t.price, 1, 1e7), u: /^https:\/\/www\.google\.com\/travel\//.test(u) ? u : '', d: typeof rq.post_data === 'string' ? rq.post_data.slice(0, 12000) : '' };
      }).filter(x => x.s && x.p).slice(0, 20),
    }));
  },

  // Hotels in one place for the dates, with Google's rating and the lowest price.
  '/p/hotels': async (b, env, ctx) => serp(hotelQuery(b, need(env.SERPAPI_KEY, 'Hotel prices')), ctx, 3600, r => ({
    list: (Array.isArray(r.properties) ? r.properties : []).map(hotel).filter(Boolean).slice(0, 40),
  })),
  // Shared cost groups. Whoever has the link (the group's id and its secret) can read the group and add to it.
  // Kept in the D1 database. Every change checks that nobody else changed the group in between,
  // so two friends adding a cost at the same moment never wipe each other out.
  '/g/new': async (b, env) => {
    const D = await db(env), id = rid(10), sec = rid(22), m = { id: rid(6), name: text(b.me, 40) || 'Me' };
    const g = { id, name: text(b.name, 60) || 'Our group', cur: /^[A-Z]{3}$/.test(String(b.cur || '')) ? b.cur : 'USD', h: await sha(sec), members: [m], expenses: [], pays: [], v: 1, upd: Date.now() };
    await D.prepare('INSERT INTO grp (id, v, upd, j) VALUES (?, ?, ?, ?)').bind(id, g.v, g.upd, JSON.stringify(g)).run();
    return { id, sec, me: m.id, g: pub(g) };
  },
  '/g/get': async (b, env) => ({ g: pub(await gload(b, env)) }),
  '/g/op': async (b, env) => {
    const o = (b.op && typeof b.op === 'object') ? b.op : {}, D = await db(env);
    for (let i = 0; i < 6; i++) {
      const g = await gload(b, env), was = g.v || 1, me = change(g, o);
      g.v = was + 1; g.upd = Date.now();
      const r = await D.prepare('UPDATE grp SET v = ?, upd = ?, j = ? WHERE id = ? AND v = ?').bind(g.v, g.upd, JSON.stringify(g), g.id, was).run();
      if (r && r.meta && r.meta.changes) return { g: pub(g), me };
    }
    throw fail(409, 'Someone else changed the group at the same time. Try again.');
  },

  // Booking emails you forwarded, newest first. They wait here until you add or delete them.
  '/m/list': async (b, env) => {
    const r = await (await db(env)).prepare('SELECT id, at, j FROM mail ORDER BY at DESC LIMIT 30').all();
    return { list: (r.results || []).map(x => { let j = {}; try { j = JSON.parse(x.j); } catch (e) { /* skip */ } return { id: x.id, at: x.at, ...j }; }) };
  },
  '/m/del': async (b, env) => {
    const id = String(b.id || '');
    if (!/^[a-f0-9]{24}$/.test(id)) throw fail(400, 'Pick the email again.');
    await (await db(env)).prepare('DELETE FROM mail WHERE id = ?').bind(id).run();
    return { ok: true };
  },

  // Photos from Unsplash. Their rules: show the photo from their address, name the photographer with a
  // link, and tell them when a photo is used (/i/used only counts it, nothing is downloaded).
  '/i/search': async (b, env, ctx) => {
    const key = need(env.UNSPLASH_KEY, 'Unsplash'), q = text(b.q, 100);
    if (q.length < 2) throw fail(400, 'Type what to look for.');
    const cacheKey = 'https://cache.tripsextant.invalid/i?' + new URLSearchParams({ q: q.toLowerCase() }), hit = await cacheGet(cacheKey);
    if (hit) return hit;
    const r = await unsplash(key, '/search/photos?' + new URLSearchParams({ query: q, per_page: '15', orientation: 'landscape', content_filter: 'high' }));
    const out = { list: (Array.isArray(r.results) ? r.results : []).map(unPhoto).filter(Boolean) };
    ctx.waitUntil(cachePut(cacheKey, out, 86400));
    return out;
  },
  '/i/used': async (b, env) => {
    const key = need(env.UNSPLASH_KEY, 'Unsplash'), dl = unDl(b.dl);
    if (!dl) throw fail(400, 'Pick the photo again.');
    await unsplash(key, dl.slice(UNSPLASH.length));
    return { ok: true };
  },

  // Events near a stop while you are there.
  '/t/events': async (b, env, ctx) => {
    const key = need(env.TICKETMASTER_KEY, 'Ticketmaster'), lat = num(b.lat, -90, 90), lng = num(b.lng, -180, 180), a = isoDay(b.a), z = isoDay(b.b);
    if (lat == null || lng == null || !a || !z || z < a) throw fail(400, 'Add the dates for this stop first.');
    const km = Math.round(num(b.km, 5, 150) ?? 40), day = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
    const q = new URLSearchParams({ geoPoint: geohash(lat, lng), radius: String(km), unit: 'km', startDateTime: day(a, -1) + 'T10:00:00Z', endDateTime: day(z, 1) + 'T14:00:00Z', size: '100', sort: 'relevance,desc', locale: '*' });
    const cacheKey = 'https://cache.tripsextant.invalid/t?' + q, hit = await cacheGet(cacheKey);
    if (hit) return hit;
    q.set('apikey', key);
    const r = await call('Ticketmaster', TICKETS + '?' + q), seen = new Set();
    const list = (r._embedded && Array.isArray(r._embedded.events) ? r._embedded.events : []).map(tmEvent).filter(x => {
      if (!x || x.d < a || x.d > z) return false;
      const k = [x.n.toLowerCase(), x.d, x.v.toLowerCase()].join('|');
      if (seen.has(k)) return false;
      seen.add(k); return true;
    }).slice(0, 60).sort((p, n) => (p.d + p.t).localeCompare(n.d + n.t));
    const out = { list };
    ctx.waitUntil(cachePut(cacheKey, out, 3600));
    return out;
  },

  // Do I need a visa? One passport country and one destination. The free plan has 120 checks a month.
  '/x/visa': async (b, env, ctx) => {
    const key = need(env.TRAVELBUDDY_KEY, 'Travel Buddy'), p = String(b.p || ''), d = String(b.d || '');
    if (!/^[A-Z]{2}$/.test(p) || !/^[A-Z]{2}$/.test(d) || p === d) throw fail(400, 'Pick your passport country first.');
    const cacheKey = 'https://cache.tripsextant.invalid/x?' + new URLSearchParams({ p, d }), hit = await cacheGet(cacheKey);
    if (hit) return hit;
    const r = await fetch(`https://${VISA_HOST}/v2/visa/check`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-RapidAPI-Key': key, 'X-RapidAPI-Host': VISA_HOST }, body: JSON.stringify({ passport: p, destination: d }) });
    let j = null;
    try { j = await r.json(); } catch (e) { /* not JSON */ }
    if (r.status === 401) throw fail(502, 'Travel Buddy turned down the key. Check TRAVELBUDDY_KEY.');
    if (r.status === 403) throw fail(502, 'Your RapidAPI account isn\u2019t subscribed to Travel Buddy yet. Open its Pricing page and choose the free plan.');
    if (r.status === 429) throw fail(429, 'This month\u2019s free visa checks are used up.');
    if (j && j.error) throw fail(404, 'Travel Buddy has nothing for that pair of countries.');
    const o = visaRule(j);
    if (!r.ok || !o) throw fail(502, 'Travel Buddy did not answer. Try again later.');
    ctx.waitUntil(cachePut(cacheKey, o, 86400));
    return o;
  },

  // Hotels in a place without any key: Xotelo's free list (Tripadvisor data). gid is the Tripadvisor place number.
  '/h/list': async (b, env, ctx) => {
    const gid = String(b.gid || '');
    if (!/^\d{3,9}$/.test(gid)) throw fail(400, 'Pick the place again.');
    const cacheKey = 'https://cache.tripsextant.invalid/h/list?g=' + gid, hit = await cacheGet(cacheKey);
    if (hit) return hit;
    const r = await call('The hotel list', `${XOTELO}/list?location_key=g${gid}&offset=0&limit=30&sort=best_value`);
    const L = r && r.result && Array.isArray(r.result.list) ? r.result.list : [];
    const out = { list: L.map(x => { const g = (x && x.geo) || {}, rv = (x && x.review_summary) || {}, im = httpsUrl(x && x.image), key = text(x && x.key, 40); return { n: text(x && x.name, 100), key: /^g\d+-d\d+$/.test(key) ? key : '', ty: text(x && x.accommodation_type, 30), r: num(rv.rating, 0, 5), v: num(rv.count, 0, 1e7), img: /^https:\/\/(dynamic-)?media-cdn\.tripadvisor\.com\//.test(im) ? im : '', lat: num(g.latitude, -90, 90), lng: num(g.longitude, -180, 180) }; }).filter(x => x.n && x.key) };
    if (out.list.length) ctx.waitUntil(cachePut(cacheKey, out, 21600));
    return out;
  },
  // One hotel for the dates: its nightly price on every site that sells it, cheapest first.
  '/h/rates': async (b, env, ctx) => {
    const key = String(b.key || ''), a = isoDay(b.a), z = isoDay(b.b), cur = /^[A-Z]{3}$/.test(String(b.cur || '')) ? b.cur : 'USD';
    if (!/^g\d+-d\d+$/.test(key) || !a || !z || z <= a) throw fail(400, 'Pick the dates again.');
    const cacheKey = 'https://cache.tripsextant.invalid/h/rates?' + new URLSearchParams({ key, a, z, cur }), hit = await cacheGet(cacheKey);
    if (hit) return hit;
    const r = await call('The hotel prices', `${XOTELO}/rates?hotel_key=${key}&chk_in=${a}&chk_out=${z}&currency=${cur}`);
    const L = r && r.result && Array.isArray(r.result.rates) ? r.result.rates : [];
    const out = { list: L.map(x => ({ s: text(x && x.name, 40), p: Math.round((num(x && x.rate, 1, 1e6) || 0) + (num(x && x.tax, 0, 1e6) || 0)) })).filter(x => x.s && x.p).sort((p, q) => p.p - q.p).slice(0, 12) };
    ctx.waitUntil(cachePut(cacheKey, out, 1800));
    return out;
  },
  // One hotel, its price on every site.
  '/p/hotel': async (b, env, ctx) => {
    const q = hotelQuery(b, need(env.SERPAPI_KEY, 'Hotel prices'));
    if (typeof b.tok !== 'string' || !/^[A-Za-z0-9+/=_-]{6,400}$/.test(b.tok)) throw fail(400, 'Pick the hotel again.');
    q.set('property_token', b.tok);
    return serp(q, ctx, 1800, r => ({ list: sitePrices([...(Array.isArray(r.featured_prices) ? r.featured_prices : []), ...(Array.isArray(r.prices) ? r.prices : [])]), rooms: roomList(r.featured_prices), info: hotelInfo(r) }));
  },

  // Prices from one airport to many cities at once (Google Travel Explore). One search.
  '/p/any': async (b, env, ctx) => {
    const key = need(env.SERPAPI_KEY, 'Flight prices'), fr = String(b.fr || '');
    if (!FARE_ID.test(fr)) throw fail(400, 'Pick where you fly from.');
    const n = (v, lo, hi, d) => String(Math.round(num(v, lo, hi) ?? d));
    const q = new URLSearchParams({
      engine: 'google_travel_explore', departure_id: fr, hl: 'en', gl: /^[A-Z]{2}$/.test(String(b.cc || '')) ? b.cc.toLowerCase() : 'us', currency: /^[A-Z]{3}$/.test(String(b.cur || '')) ? b.cur : 'USD',
      type: '1', month: n(b.mo, 0, 12, 0), travel_duration: n(b.du, 1, 3, 2), adults: n(b.ad, 1, 9, 1), children: n(b.ch, 0, 8, 0), travel_class: n(b.cl, 1, 4, 1), stops: n(b.st, 0, 3, 0), api_key: key,
    });
    return serp(q, ctx, 10800, r => ({
      list: (Array.isArray(r.destinations) ? r.destinations : []).map(x => {
        const g = (x && x.gps_coordinates) || {}, ap = text(x && x.destination_airport && x.destination_airport.code, 4).toUpperCase(), img = httpsUrl(x && x.thumbnail), id = text(x && x.destination_id, 20);
        return {
          id: FARE_ID.test(id) ? id : '', name: text(x && x.name, 80), country: text(x && x.country, 60), lat: num(g.latitude, -90, 90), lng: num(g.longitude, -180, 180),
          ap: /^[A-Z]{3}$/.test(ap) ? ap : '', dep: isoDay(x && x.start_date), ret: isoDay(x && x.end_date), p: num(x && x.flight_price, 1, 1e7), h: num(x && x.hotel_price, 1, 1e7),
          mins: num(x && x.flight_duration, 1, 1e5), stops: num(x && x.number_of_stops, 0, 9), al: text(x && x.airline, 40),
          img: /^https:\/\/encrypted-tbn\d\.gstatic\.com\/images\?/.test(img) ? img : '',
        };
      }).filter(x => x.name && x.p).slice(0, 80),
    }));
  },

  // FlightAware: live status for one flight on one day. Works from 2 days before departure.
  '/f/flight': async (b, env, ctx) => {
    const key = need(env.AEROAPI_KEY, 'FlightAware');
    const ident = String(b.ident || '').toUpperCase().replace(/\s+/g, '');
    if (!/^[A-Z0-9]{2,3}\d{1,4}[A-Z]?$/.test(ident)) throw fail(400, 'Bad flight number.');
    const date = String(b.date || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw fail(400, 'Bad date.');
    const from = /^[A-Z]{3}$/.test(String(b.from || '')) ? b.from : '';
    const day = Date.parse(date + 'T00:00:00Z');
    if (!isFinite(day)) throw fail(400, 'Bad date.');
    const now = Date.now(), lo = now - 9 * 864e5, hi = now + 2 * 864e5 - 6e4;
    let start = day - 864e5, end = day + 2 * 864e5;
    if (start > hi) return { later: true };
    if (end < lo) return { past: true };
    start = Math.max(start, lo); end = Math.min(end, hi);
    const cacheKey = 'https://cache.tripsextant.invalid/f/flight?' + new URLSearchParams({ ident, date, from });
    const hit = await cacheGet(cacheKey);
    if (hit) return hit;
    const iso = ms => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');
    const r = await call('FlightAware', `${AERO}/flights/${encodeURIComponent(ident)}?ident_type=designator&start=${iso(start)}&end=${iso(end)}&max_pages=1`, { headers: { 'x-apikey': key } });
    const L = Array.isArray(r.flights) ? r.flights : [];
    const localDate = f => { try { return new Intl.DateTimeFormat('en-CA', { timeZone: (f.origin && f.origin.timezone) || 'UTC', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(f.scheduled_out || f.scheduled_off)); } catch (e) { return ''; } };
    const f = L.find(x => localDate(x) === date && (!from || (x.origin && x.origin.code_iata === from))) || L.find(x => localDate(x) === date);
    const out = f ? {
      status: text(f.status, 60), cancelled: !!f.cancelled, diverted: !!f.diverted,
      progress: typeof f.progress_percent === 'number' ? f.progress_percent : null,
      depDelay: typeof f.departure_delay === 'number' ? f.departure_delay : null,
      arrDelay: typeof f.arrival_delay === 'number' ? f.arrival_delay : null,
      aircraft: text(f.aircraft_type, 12),
      dep: end2(f.origin, f.scheduled_out, f.estimated_out, f.actual_out, f.gate_origin, f.terminal_origin),
      arr: { ...end2(f.destination, f.scheduled_in, f.estimated_in, f.actual_in, f.gate_destination, f.terminal_destination), bag: text(f.baggage_claim, 12) },
    } : { none: true };
    ctx && ctx.waitUntil && ctx.waitUntil(cachePut(cacheKey, out, 300));
    return out;
  },
};

// ---------- helpers ----------
const PLACE_ID = /^[A-Za-z0-9_-]{10,300}$/;
const PHOTO = /^places\/[A-Za-z0-9_-]{10,300}\/photos\/[A-Za-z0-9_-]{10,600}$/;
const GMAPS_HOST = /^(maps\.app\.goo\.gl|goo\.gl|(www\.|maps\.)?google\.[a-z.]{2,6})$/i;
const SHORT_HOST = /^(maps\.app\.goo\.gl|goo\.gl)$/i;

// Plaid helpers. Only the fields the app needs leave this Worker: no account numbers.
const PLAID_HOSTS = { sandbox: 'https://sandbox.plaid.com', production: 'https://production.plaid.com' };
async function plaid(env, path, body) {
  if (!env.PLAID_CLIENT_ID || !env.PLAID_SECRET || !env.BANK_KEY) throw fail(503, 'Bank connections are not set up on your key server.');
  const base = env.PLAID_ENV === 'production' ? PLAID_HOSTS.production : PLAID_HOSTS.sandbox;
  const r = await fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ client_id: env.PLAID_CLIENT_ID, secret: env.PLAID_SECRET, ...body }) });
  let j = null;
  try { j = await r.json(); } catch (e) { /* not JSON */ }
  if (r.ok && j) return j;
  const code = j && typeof j.error_code === 'string' ? j.error_code : '';
  if (/^(ITEM_LOGIN_REQUIRED|PENDING_EXPIRATION|PENDING_DISCONNECT|ACCESS_NOT_GRANTED|NO_ACCOUNTS)$/.test(code)) throw fail(409, 'Your bank wants you to sign in again.');
  if (/^(INVALID_ACCESS_TOKEN|ITEM_NOT_FOUND)$/.test(code)) throw fail(410, 'This bank connection no longer works. Remove it and connect again.');
  if (code === 'INVALID_API_KEYS' || r.status === 401) throw fail(502, 'Plaid turned down the keys. Check PLAID_CLIENT_ID, PLAID_SECRET and PLAID_ENV.');
  if (r.status === 429 || /RATE_LIMIT/.test(code)) throw fail(429, 'Plaid says too many requests. Try again later.');
  if (code === 'PRODUCT_NOT_READY') throw fail(425, 'Your bank is still sending transactions. Try again in a minute.');
  // Pass on Plaid's own reason so a refusal can be fixed. It holds no keys or bank details.
  const shown = /^[A-Z0-9_]{2,60}$/.test(code) ? code : '';
  const why = j ? text(j.display_message, 100) || text(j.error_message, 100) : '';
  const msg = shown ? `Plaid says: ${why || 'no reason given'} (${shown})`
    : why ? `Plaid says: ${why}` : `Plaid did not answer (error ${r.status}). Try again later.`;
  throw fail(502, msg);
}
function txn(x) {
  const l = (x && x.location) || {}, pf = (x && x.personal_finance_category) || {}, cp = (x && Array.isArray(x.counterparties) && x.counterparties[0]) || {};
  const day = v => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : '';
  const cc = text(l.country, 2).toUpperCase();
  const o = {
    id: text(x.transaction_id, 100), acct: text(x.account_id, 100), d: day(x.authorized_date) || day(x.date),
    a: num(x.amount, -1e8, 1e8), c: text(x.iso_currency_code || x.unofficial_currency_code, 8).toUpperCase(),
    n: text(x.merchant_name || cp.name || x.name, 120), raw: text(x.name, 120), cat: text(pf.detailed || pf.primary, 60),
    city: text(l.city, 60), reg: text(l.region, 40), cc: /^[A-Z]{2}$/.test(cc) ? cc : '', lat: num(l.lat, -90, 90), lon: num(l.lon, -180, 180),
    ch: text(x.payment_channel, 12), p: x.pending ? 1 : 0, pt: text(x.pending_transaction_id, 100),
  };
  for (const k of Object.keys(o)) if (o[k] === '' || o[k] == null || o[k] === 0 && k === 'p') delete o[k];
  return o;
}
const AAD = new TextEncoder().encode('tripsextant-bank-v1');
async function bankKey(env) {
  const raw = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('tripsextant-bank:' + String(env.BANK_KEY || '')));
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
}
const b64u = u => btoa(String.fromCharCode(...u)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
async function seal(env, plain) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: AAD }, await bankKey(env), new TextEncoder().encode(plain)));
  const out = new Uint8Array(12 + ct.length); out.set(iv); out.set(ct, 12);
  return 'b1.' + b64u(out);
}
async function unseal(env, v) {
  if (!env.BANK_KEY) throw fail(503, 'Bank connections are not set up on your key server.');
  if (typeof v !== 'string' || !/^b1\.[A-Za-z0-9_-]{40,800}$/.test(v)) throw fail(400, 'Missing the bank connection.');
  try {
    const u = unb64u(v.slice(3));
    return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: u.slice(0, 12), additionalData: AAD }, await bankKey(env), u.slice(12)));
  } catch (e) { throw fail(410, 'This bank connection can\'t be opened. If BANK_KEY changed, remove it and connect again.'); }
}

// Flight price helpers. The key goes only to SerpApi, and only the fields the app shows come back.
const FARE_ID = /^([A-Z]{3}|\/m\/[0-9a-z_]{2,12})$/;
function isoDay(v) { return /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) && isFinite(Date.parse(v + 'T00:00:00Z')) ? String(v) : ''; }
function fareQuery(b, key) {
  const fr = String(b.fr || ''), to = String(b.to || '');
  if (!FARE_ID.test(fr) || !FARE_ID.test(to) || fr === to) throw fail(400, 'Pick two different airports.');
  const n = (v, lo, hi, d) => String(Math.round(num(v, lo, hi) ?? d));
  return new URLSearchParams({
    departure_id: fr, arrival_id: to, hl: 'en', gl: /^[A-Z]{2}$/.test(String(b.cc || '')) ? b.cc.toLowerCase() : 'us', currency: /^[A-Z]{3}$/.test(String(b.cur || '')) ? b.cur : 'USD',
    adults: n(b.ad, 1, 9, 1), children: n(b.ch, 0, 8, 0), travel_class: n(b.cl, 1, 4, 1), stops: n(b.st, 0, 3, 0), api_key: key,
  });
}
function hotelQuery(b, key) {
  const q = text(b.q, 120), a = isoDay(b.a), z = isoDay(b.b);
  if (!q || !a || !z || z <= a) throw fail(400, 'Pick a place and dates.');
  return new URLSearchParams({ engine: 'google_hotels', q, check_in_date: a, check_out_date: z, adults: String(Math.round(num(b.g, 1, 16) ?? 2)), hl: 'en', gl: /^[A-Z]{2}$/.test(String(b.cc || '')) ? b.cc.toLowerCase() : 'us', currency: /^[A-Z]{3}$/.test(String(b.cur || '')) ? b.cur : 'USD', api_key: key });
}
const night = x => { const r = (x && x.rate_per_night) || {}; return num(r.extracted_lowest ?? r.extracted_after_taxes_fees, 1, 1e7); };
const gImg = u => { const s = httpsUrl(u); return /^https:\/\/lh\d\.googleusercontent\.com\//.test(s) ? s.replace(/=[sw]\d+[^/=]*$/, '=w1200-h800-k-no') : ''; };
// The rooms each site sells, with a price each, cheapest first.
function roomList(F) {
  const out = [];
  for (const f of Array.isArray(F) ? F : []) {
    const s = text(f && f.source, 60);
    for (const x of Array.isArray(f && f.rooms) ? f.rooms : []) { const p = night(x), n = text(x && x.name, 90); if (s && p && n) out.push({ s, n, p, g: num(x.num_guests, 1, 20), u: httpsUrl(x.link) || httpsUrl(f.link), img: gImg(Array.isArray(x.images) && x.images[0]) }); }
  }
  return out.sort((a, b) => a.p - b.p).slice(0, 40);
}
// What the hotel is like: words, photos, what it has, what is close by.
function hotelInfo(r) {
  const t = x => (x && Array.isArray(x.transportations) && x.transportations[0]) || {};
  return {
    n: text(r.name, 100), desc: text(r.description, 700), addr: text(r.address, 160), phone: text(r.phone, 40), ci: text(r.check_in_time, 20), co: text(r.check_out_time, 20),
    cls: num(r.extracted_hotel_class, 1, 5), r: num(r.overall_rating, 0, 5), v: num(r.reviews, 0, 1e7),
    am: (Array.isArray(r.amenities) ? r.amenities : []).slice(0, 24).map(a => text(a, 40)).filter(Boolean),
    imgs: (Array.isArray(r.images) ? r.images : []).slice(0, 9).map(x => gImg(x && (x.thumbnail || x.original_image))).filter(Boolean),
    near: (Array.isArray(r.nearby_places) ? r.nearby_places : []).slice(0, 6).map(x => ({ n: text(x && x.name, 60), t: text(t(x).duration, 20), k: text(t(x).type, 20) })).filter(x => x.n),
  };
}
// The D1 database: shared cost groups and forwarded emails. The tables are made the first time they are needed.
const hasDb = env => !!(env.DB && typeof env.DB.prepare === 'function');
let TABLES = false;
async function db(env) {
  if (!hasDb(env)) throw fail(501, 'Storage is not set up on this server yet.');
  if (!TABLES) {
    await env.DB.batch([
      env.DB.prepare('CREATE TABLE IF NOT EXISTS grp (id TEXT PRIMARY KEY, v INTEGER NOT NULL, upd INTEGER NOT NULL, j TEXT NOT NULL)'),
      env.DB.prepare('CREATE TABLE IF NOT EXISTS mail (id TEXT PRIMARY KEY, at INTEGER NOT NULL, j TEXT NOT NULL)'),
    ]);
    TABLES = true;
  }
  return env.DB;
}
// One change to a group. Returns the member id when someone joined.
function change(g, o) {
  const has = id => g.members.some(m => m.id === id), today = new Date().toISOString().slice(0, 10);
  const amt = v => { const a = Math.round((num(v, 0.01, 1e7) || 0) * 100) / 100; if (!(a > 0)) throw fail(400, 'Type the amount first.'); return a; };
  if (o.t === 'join') {
    const name = text(o.name, 40); if (!name) throw fail(400, 'Type your name.');
    const f = g.members.find(m => m.name.toLowerCase() === name.toLowerCase());
    if (f) return f.id;
    if (g.members.length >= 30) throw fail(400, 'This group is full.');
    const m = { id: rid(6), name }; g.members.push(m); return m.id;
  }
  if (o.t === 'addx') {
    const x = o.x || {}, split = (Array.isArray(x.split) ? x.split : []).filter(has).slice(0, 30);
    if (!has(x.by) || !split.length) throw fail(400, 'Pick who paid and who shares it.');
    if (g.expenses.length >= 500) throw fail(400, 'This group has too many costs. Start a new one.');
    g.expenses.push({ id: rid(8), label: text(x.label, 120) || 'Shared cost', amount: amt(x.amount), by: x.by, split: [...new Set(split)], date: today });
  } else if (o.t === 'delx') g.expenses = g.expenses.filter(x => x.id !== o.id);
  else if (o.t === 'pay') {
    if (!has(o.from) || !has(o.to) || o.from === o.to) throw fail(400, 'Pick two people.');
    if (g.pays.length >= 500) throw fail(400, 'This group has too many payments. Start a new one.');
    g.pays.push({ id: rid(8), from: o.from, to: o.to, amount: amt(o.amount), date: today });
  } else if (o.t === 'delpay') g.pays = g.pays.filter(x => x.id !== o.id);
  else if (o.t === 'name') g.name = text(o.name, 60) || g.name;
  else throw fail(400, 'Unknown change.');
  return '';
}
const rid = n => { const a = new Uint8Array(n); crypto.getRandomValues(a); return [...a].map(x => 'abcdefghijklmnopqrstuvwxyz0123456789'[x % 36]).join(''); };
const sha = async s => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map(x => x.toString(16).padStart(2, '0')).join('');
const pub = g => { const { h, ...o } = g; return o; };
async function gload(b, env) {
  const id = String(b.id || ''), sec = String(b.sec || '');
  if (!/^[a-z0-9]{10}$/.test(id) || !/^[a-z0-9]{22}$/.test(sec)) throw fail(404, 'This group link does not work.');
  const row = await (await db(env)).prepare('SELECT j FROM grp WHERE id = ?').bind(id).first();
  let g = null; try { g = JSON.parse((row && row.j) || 'null'); } catch (e) { /* damaged row */ }
  if (!g || !sameText(g.h || '', await sha(sec))) throw fail(404, 'This group link does not work.');
  return g;
}
function sitePrices(L) {
  const M = new Map();
  for (const x of Array.isArray(L) ? L : []) { const s = text(x && x.source, 60), p = night(x), u = httpsUrl(x && x.link); if (s && p && (!M.has(s) || p < M.get(s).p)) M.set(s, { s, p, u, of: !!x.official }); }
  return [...M.values()].sort((a, b) => a.p - b.p).slice(0, 14);
}
function hotel(x) {
  const p = night(x), n = text(x && x.name, 100), g = (x && x.gps_coordinates) || {}, im = httpsUrl(x && Array.isArray(x.images) && x.images[0] && x.images[0].thumbnail);
  if (!p || !n) return null;
  return { n, p, ty: text(x.type, 30), st: num(x.extracted_hotel_class, 1, 5), r: num(x.overall_rating, 0, 5), v: num(x.reviews, 0, 1e7), am: (Array.isArray(x.amenities) ? x.amenities : []).slice(0, 4).map(a => text(a, 40)).filter(Boolean), img: /^https:\/\/lh\d\.googleusercontent\.com\//.test(im) ? im : '', lat: num(g.latitude, -90, 90), lng: num(g.longitude, -180, 180), tok: text(x.property_token, 400), ps: sitePrices(x.prices) };
}
async function serp(q, ctx, secs, pick) {
  const c = new URLSearchParams(q); c.delete('api_key');
  const cacheKey = 'https://cache.tripsextant.invalid/p?' + c;
  const hit = await cacheGet(cacheKey);
  if (hit) return hit;
  const r = await fetch(SERP + '?' + q);
  let j = null;
  try { j = await r.json(); } catch (e) { /* not JSON */ }
  const err = j && typeof j.error === 'string' ? j.error : '';
  if (r.status === 401 || r.status === 403) throw fail(502, 'SerpApi turned down the key. Check SERPAPI_KEY.');
  if (r.status === 429 || /run out of searches/i.test(err)) throw fail(429, 'This month\u2019s price searches are used up. Open the search in Google Flights instead.');
  if (err && !/returned any results|no results/i.test(err)) throw fail(502, 'Google Flights did not answer: ' + text(err.replace(/api_key=[^&\s]+/g, ''), 120));
  if (!j || (!r.ok && !err)) throw fail(502, 'Google Flights did not answer. Try again in a minute.');
  const out = pick(j);
  if (!err) ctx && ctx.waitUntil && ctx.waitUntil(cachePut(cacheKey, out, secs));
  return out;
}
function fare(x, best) {
  const p = num(x && x.price, 1, 1e7), L = x && Array.isArray(x.flights) ? x.flights.slice(0, 6) : [];
  if (!p || !L.length) return null;
  const air = v => { const c = text(v && v.id, 4).toUpperCase(); return /^[A-Z]{3}$/.test(c) ? c : ''; };
  const when = v => { const t = text(v && v.time, 20); return /^\d{4}-\d{2}-\d{2} \d{1,2}:\d{2}$/.test(t) ? t : ''; };
  const logo = httpsUrl(x.airline_logo), ce = x.carbon_emissions || {};
  return {
    p, b: best, mins: num(x.total_duration, 1, 1e5), stops: L.length - 1,
    al: [...new Set(L.map(l => text(l.airline, 40)).filter(Boolean))],
    logo: /^https:\/\/www\.gstatic\.com\/flights\/airline_logos\//.test(logo) ? logo : '',
    legs: L.map(l => ({ f: air(l.departure_airport), ft: when(l.departure_airport), t: air(l.arrival_airport), tt: when(l.arrival_airport), al: text(l.airline, 40), fno: text(l.flight_number, 10), mins: num(l.duration, 1, 1e4), ap: text(l.airplane, 40) })),
    lay: (Array.isArray(x.layovers) ? x.layovers : []).slice(0, 5).map(l => ({ id: air(l), name: text(l && l.name, 80), mins: num(l && l.duration, 1, 1e5), night: !!(l && l.overnight) })),
    co: num(ce.this_flight, 1, 1e8), coPct: num(ce.difference_percent, -100, 1000),
    bt: typeof x.booking_token === 'string' && x.booking_token.length <= 3000 ? x.booking_token : '',
    tok: typeof x.departure_token === 'string' && x.departure_token.length <= 3000 ? x.departure_token : '',
  };
}

// A forwarded email, dropped off by CloudMailin (JSON, "normalized"). Only its text is kept: no files,
// no pictures, and card numbers are blanked out. It is deleted when you add or
// delete it in the app, or after 60 days.
async function mailIn(req, env) {
  const say = (status, t) => new Response(t, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } });
  if (req.method !== 'POST') return say(405, 'Use POST.');
  const want = String(env.MAIL_TOKEN || '');
  if (want.length < 16 || !hasDb(env)) return say(503, 'Forwarded emails are not set up on this server yet.');
  if (!sameText(mailKey(req.headers.get('Authorization') || ''), want)) return say(401, 'Wrong or missing Authorization header.');
  if (+(req.headers.get('Content-Length') || 0) > 3e6) return say(413, 'This email is too large.');
  let b = null;
  try { const t = await req.text(); if (t.length > 3e6) return say(413, 'This email is too large.'); b = JSON.parse(t); } catch (e) { /* below */ }
  if (!b || typeof b !== 'object' || !b.envelope) return say(400, 'Send the email as normalized JSON.');
  const H = {};
  for (const [k, v] of Object.entries(b.headers && typeof b.headers === 'object' ? b.headers : {})) H[k.toLowerCase().replace(/-/g, '_')] = Array.isArray(v) ? v[0] : v;
  const plain = typeof b.plain === 'string' ? tidy(b.plain.slice(0, 100000)) : '', html = plain.length < 200 && typeof b.html === 'string' ? htmlText(b.html.slice(0, 300000)) : '';
  const body = hideCards((html.length > plain.length ? html : plain).slice(0, 20000));
  const j = { s: hideCards(text(H.subject, 200)), f: text(H.from || b.envelope.from, 160), t: body, n: (Array.isArray(b.attachments) ? b.attachments : []).filter(a => a && a.disposition !== 'inline').map(a => text(a.file_name, 80)).filter(Boolean).slice(0, 5) };
  if (!j.s && !j.t) return say(200, 'Empty email, nothing kept.');
  const D = await db(env), id = (await sha([text(H.message_id, 300), j.f, j.s, j.t].join('\n'))).slice(0, 24), now = Date.now();
  const c = await D.prepare('SELECT COUNT(*) AS n FROM mail').first();
  if (c && c.n >= 200) return say(507, 'Too many emails are waiting. Add or delete some in the app first.');
  await D.batch([
    D.prepare('DELETE FROM mail WHERE at < ?').bind(now - 60 * 864e5),
    D.prepare('INSERT OR IGNORE INTO mail (id, at, j) VALUES (?, ?, ?)').bind(id, now, JSON.stringify(j)),
  ]);
  return say(200, 'Kept.');
}
// The secret from the Authorization header: on its own, after "Bearer", or as the password of "Basic".
function mailKey(h) {
  const m = /^(bearer|basic)\s+(.+)$/i.exec(h.trim());
  if (!m) return h.trim();
  if (/bearer/i.test(m[1])) return m[2].trim();
  try { const t = atob(m[2].trim()); return t.slice(t.indexOf(':') + 1); } catch (e) { return ''; }
}
// Blanks out numbers that pass the card number check. Dates in a row are left alone.
const hideCards = s => s.replace(/(?<![\w+])(?:\d[ -]?){12,18}\d(?!\w)/g, m => {
  if (/\d{4}-\d\d-\d\d/.test(m)) return m;
  let n = 0;
  [...m.replace(/\D/g, '')].reverse().forEach((c, i) => { const d = +c * (i % 2 ? 2 : 1); n += d > 9 ? d - 9 : d; });
  return n % 10 ? m : '[card number hidden]';
});
const tidy = s => s.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u200b-\u200f\u2060\ufeff\u00ad\u034f]/g, '').replace(/[ \t\u00a0]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '\u2013', mdash: '\u2014', rarr: '\u2192', euro: '\u20ac', pound: '\u00a3', copy: '\u00a9', rsquo: '\u2019', lsquo: '\u2018', eacute: '\u00e9' };
const unent = s => s.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|([a-z]{2,8}));/gi, (m, d, x, n) => { if (n) return ENT[n.toLowerCase()] ?? m; const c = d ? +d : parseInt(x, 16); return c > 31 && c < 0x110000 ? String.fromCodePoint(c) : ' '; });
const htmlText = h => tidy(unent(h.replace(/\s+/g, ' ').replace(/<!--.*?-->/g, '').replace(/<(style|script|head|title)\b.*?<\/\1\s*>/gi, '').replace(/<(?:br|\/p|\/div|\/tr|\/li|\/h[1-6]|\/table)\b[^>]*>/gi, '\n').replace(/<\/t[dh]\s*>/gi, ' ').replace(/<[^>]*>/g, '')));
const plainText = (v, n) => typeof v === 'string' ? text(unent(v.replace(/<[^>]*>/g, ' ')).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' '), n) : '';

async function unsplash(key, path) {
  const r = await fetch(UNSPLASH + path, { headers: { 'Authorization': 'Client-ID ' + key, 'Accept-Version': 'v1' } });
  let j = null;
  try { j = await r.json(); } catch (e) { /* not JSON */ }
  if (r.ok && j) return j;
  // Unsplash answers 403 both for a bad key and when the hour's requests are used up.
  if (r.status === 429 || (r.status === 403 && r.headers.get('X-Ratelimit-Remaining') === '0')) throw fail(429, 'This hour\u2019s Unsplash searches are used up. Try again in an hour.');
  if (r.status === 401 || r.status === 403) throw fail(502, 'Unsplash turned down the key. Check UNSPLASH_KEY.');
  throw fail(502, 'Unsplash did not answer. Try again later.');
}
const unDl = v => { const u = httpsUrl(v); return /^https:\/\/api\.unsplash\.com\/photos\/[\w-]{5,40}\/download(\?[\w%=&.~-]{0,400})?$/.test(u) ? u : ''; };
function unPhoto(x) {
  const u = (x && x.urls) || {}, l = (x && x.links) || {}, w = (x && x.user) || {}, reg = httpsUrl(u.regular), raw = httpsUrl(u.raw), ref = v => { const h = httpsUrl(v); return /^https:\/\/unsplash\.com\//.test(h) ? h.split('?')[0] + '?utm_source=tripsextant&utm_medium=referral' : ''; };
  if (!/^https:\/\/images\.unsplash\.com\//.test(reg) || x.premium || x.plus) return null;
  return {
    url: reg, big: /^https:\/\/images\.unsplash\.com\//.test(raw) ? raw + '&w=2000&q=80&fm=jpg&fit=max' : '', by: text(w.name || w.username, 60) || 'Photographer', to: ref(w.links && w.links.html) || ref(l.html), dl: unDl(l.download_location),
    k: text([x.description, x.alt_description, ...(Array.isArray(x.tags) ? x.tags : []).map(t => t && t.title), String(x.slug || '').replace(/-/g, ' ')].filter(v => typeof v === 'string' && v).join(' '), 400),
  };
}

// Ticketmaster looks around a point given as a geohash.
function geohash(lat, lng) {
  const A = '0123456789bcdefghjkmnpqrstuvwxyz'; let a = [-90, 90], o = [-180, 180], out = '', bit = 0, n = 0, even = true;
  while (out.length < 8) {
    const r = even ? o : a, v = even ? lng : lat, m = (r[0] + r[1]) / 2;
    n = n * 2 + (v >= m ? 1 : 0); if (v >= m) r[0] = m; else r[1] = m;
    even = !even; if (++bit === 5) { out += A[n]; bit = 0; n = 0; }
  }
  return out;
}
function tmEvent(x) {
  const st = (x && x.dates && x.dates.start) || {}, v = (x && x._embedded && Array.isArray(x._embedded.venues) && x._embedded.venues[0]) || {}, c = (Array.isArray(x && x.classifications) ? x.classifications : []).find(k => k && k.primary) || {}, p = (Array.isArray(x && x.priceRanges) ? x.priceRanges : [])[0] || {}, n = text(x && x.name, 140), d = isoDay(st.localDate), code = text(x && x.dates && x.dates.status && x.dates.status.code, 20), g = v.location || {};
  if (!n || !d || x.test || /^cancell?ed$/i.test(code) || /\b(parking|vip package|hotel package|premium seating|suite deposit)\b/i.test(n)) return null;
  const im = (Array.isArray(x.images) ? x.images : []).filter(i => i && i.ratio === '16_9' && i.width >= 300 && /^https:\/\/[\w.-]+\.(ticketm\.net|ticketmaster\.[a-z.]{2,6})\//.test(httpsUrl(i.url))).sort((q, w) => q.width - w.width)[0];
  const nm = k => { const t = text(k && k.name, 40); return /^(undefined|other)$/i.test(t) ? '' : t; };
  return {
    id: text(x.id, 40), n, u: httpsUrl(String(x.url || '').replace(/^http:/, 'https:')), d, t: /^\d\d:\d\d/.test(st.localTime || '') && !st.timeTBA && !st.noSpecificTime ? st.localTime.slice(0, 5) : '',
    v: text(v.name, 80), c: text(v.city && v.city.name, 60), lat: num(g.latitude, -90, 90), lng: num(g.longitude, -180, 180), s: nm(c.segment), g: nm(c.genre),
    lo: num(p.min, 1, 1e6), cur: /^[A-Z]{3}$/.test(p.currency || '') ? p.currency : '', st: /^(postponed|rescheduled|offsale)$/i.test(code) ? code.toLowerCase() : '', img: im ? httpsUrl(im.url) : '',
  };
}

function visaRule(j) {
  const D = (j && j.data) || {}, V = D.visa_rules || {}, to = D.destination || {}, col = c => /^(green|yellow|blue|red)$/.test(c || '') ? c : '';
  const rule = r => r && typeof r === 'object' && plainText(r.name, 60) ? { n: plainText(r.name, 60), d: plainText(r.duration, 40), c: col(r.color), u: httpsUrl(r.link), x: plainText(r.note || r.comment, 400) } : null, a = rule(V.primary_rule);
  if (!a) return null;
  const R = Array.isArray(D.mandatory_registrations) ? D.mandatory_registrations : D.mandatory_registration ? [D.mandatory_registration] : [];
  return { a, b: rule(V.secondary_rule), reg: R.map(rule).filter(Boolean).slice(0, 4), ex: (Array.isArray(V.exception_rules) ? V.exception_rules : []).length, val: plainText(to.passport_validity, 160), gov: httpsUrl(to.government_website), emb: httpsUrl(to.embassy_url), at: Date.now() };
}

function fail(status, message) { const e = new Error(message); e.status = status; e.show = true; return e; }
function need(key, name) { if (!key) throw fail(503, `${name} is not set up on your key server.`); return key; }
function text(v, n) { return typeof v === 'string' ? v.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n) : ''; }
function num(v, lo, hi) { const n = typeof v === 'number' ? v : parseFloat(v); return isFinite(n) && n >= lo && n <= hi ? n : null; }
function httpsUrl(v) { try { const u = new URL(String(v || '')); return u.protocol === 'https:' ? u.toString().slice(0, 1000) : ''; } catch (e) { return ''; } }
function viatorUrl(v) { const u = httpsUrl(v); try { return u && /(^|\.)viator\.com$/i.test(new URL(u).hostname) ? u : ''; } catch (e) { return ''; } }
function sameText(a, b) {
  if (a.length !== b.length) return false;
  let x = 0;
  for (let i = 0; i < a.length; i++) x |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return x === 0;
}

// A light limit per visitor, so a leaked passcode can't run up a bill quickly.
// Set daily quotas in Google Cloud too: that is the real cost cap.
const HITS = new Map();
function rateOk(req) {
  const ip = req.headers.get('CF-Connecting-IP') || 'local', now = Date.now();
  const h = HITS.get(ip) || { n: 0, at: now };
  if (now - h.at > 60000) { h.n = 0; h.at = now; }
  h.n++; HITS.set(ip, h);
  if (HITS.size > 500) for (const [k, v] of HITS) if (now - v.at > 60000) HITS.delete(k);
  return h.n <= 90;
}

async function call(name, url, init) {
  const r = await fetch(url, init);
  let j = null;
  try { j = await r.json(); } catch (e) { /* not JSON */ }
  if (r.ok && j) return j;
  if (r.status === 401 || r.status === 403) throw fail(502, `${name} turned down the key. Check it in your ${name} account.`);
  if (r.status === 429) throw fail(429, `${name} says too many requests. Try again later.`);
  if (r.status === 404) throw fail(404, `${name} has nothing for that.`);
  throw fail(502, `${name} did not answer. Try again later.`);
}

function viator(env, key, body) {
  const base = /^https:\/\/api(\.sandbox)?\.viator\.com\/partner$/.test(env.VIATOR_BASE || '') ? env.VIATOR_BASE : VIATOR;
  return call('Viator', base + '/search/freetext', {
    method: 'POST',
    headers: { 'exp-api-key': key, 'Accept': 'application/json;version=2.0', 'Accept-Language': 'en-US', 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

function pickImage(images) {
  if (!Array.isArray(images) || !images.length) return '';
  const im = images.find(x => x && x.isCover) || images[0];
  const v = (im && Array.isArray(im.variants) ? im.variants : []).filter(x => x && x.url && x.width >= 150).sort((a, b) => a.width - b.width)[0];
  const u = v ? httpsUrl(v.url) : '';
  try { return u && /(^|\.)(tripadvisor\.com|viator\.com)$/i.test(new URL(u).hostname) ? u : ''; } catch (e) { return ''; }
}

function end2(a, sched, est, act, gate, term) {
  a = a || {};
  return {
    code: text(a.code_iata || a.code, 4), city: text(a.city, 60), tz: text(a.timezone, 40),
    sched: text(sched, 30), est: text(est, 30), act: text(act, 30),
    gate: text(gate, 10), term: text(term, 10),
  };
}

function readMapsUrl(url) {
  const path = decodeURIComponent(url.pathname.replace(/\+/g, ' '));
  let name = '', lat = null, lng = null;
  const m = path.match(/\/maps\/place\/([^/]+)/);
  if (m) name = m[1];
  const d = url.toString().match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/) || path.match(/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/);
  if (d) { lat = num(d[1], -90, 90); lng = num(d[2], -180, 180); }
  const q = url.searchParams.get('q') || url.searchParams.get('query') || '';
  if (!name && q && !/^-?\d+(\.\d+)?,\s*-?\d+(\.\d+)?$/.test(q)) name = q;
  if (!name && !d && q) { const c = q.split(','); lat = num(c[0], -90, 90); lng = num(c[1], -180, 180); }
  return { name: text(name, 120), lat, lng };
}

async function cacheGet(key) {
  try { if (typeof caches === 'undefined') return null; const r = await caches.default.match(key); return r ? await r.json() : null; } catch (e) { return null; }
}
async function cachePut(key, obj, secs) {
  try { if (typeof caches === 'undefined') return; await caches.default.put(key, new Response(JSON.stringify(obj), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'max-age=' + secs } })); } catch (e) { /* cache is best effort */ }
}
