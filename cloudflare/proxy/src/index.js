/**
 * Unified proxy Cloudflare Worker — scaffolding for T-PX01 (issue #189).
 *
 * Plain ESM JavaScript: no bundler, no npm dependencies, no package.json
 * (REQ-PX01 / NFR-PX03 / D-PX01). Route skeletons live here; real handlers
 * arrived in T-PX02..T-PX05 (single writer per file, chained tasks).
 * IGDB route + Twitch token cache landed in T-PX03, Discogs in T-PX04, and
 * T-PX05 completed the CORS fail-closed gate, the OPTIONS preflight
 * (API-PX07 / AC-PX13) and the 10 s upstream timeouts (NFR-PX01 / AC-PX15).
 *
 * Source of truth for the route map is specs-delta API-PX01..API-PX06:
 * the Steam-backed routes are "/", "/login", "/callback" and "/owned"
 * (no "/steam" prefix, despite the wording of issue #189).
 *
 * SEC-PX01: all secrets are read from `env` at request time (env.STEAM_API_KEY,
 * env.IGDB_CLIENT_ID, env.IGDB_CLIENT_SECRET, env.DISCOGS_TOKEN — names only,
 * never values) and are injected with `wrangler secret put`. Nothing sensitive
 * is hardcoded in this file.
 */

/** Ordered route list reported by the health endpoint (API-PX01). */
const ROUTES = [
  'GET /',
  'GET /login',
  'GET /callback',
  'GET /owned',
  'ANY /igdb/*',
  'ANY /discogs/*',
];

/**
 * SEC-PX03: parse ALLOWED_ORIGIN into a trimmed list without empty entries.
 * Hook: callers read env.ALLOWED_ORIGIN, never a literal.
 */
function parseAllowedOrigin(value) {
  if (typeof value !== 'string') {
    return [];
  }
  return value
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry !== '');
}

/**
 * CORS helpers (API-PX07 / SEC-PX02, completed in T-PX05).
 * D-PX09a: fail-closed — an empty or missing ALLOWED_ORIGIN never allows any
 * origin (declared divergence from the original Worker, which was fail-open
 * and answered `Access-Control-Allow-Origin: *`).
 * Returns `{}` for requests without an `Origin` header (no CORS headers at
 * all), the echo headers for a whitelisted origin (exact match, no `*`, no
 * reflection), or `null` when the caller must answer 403 "Origen no permitido."
 * with NO Access-Control-Allow-Origin header (SEC-PX02 / AC-PX13).
 */
function corsHeaders(request, env) {
  const origin = request.headers.get('Origin');
  if (!origin) {
    // Same-origin / curl style requests: no CORS headers at all.
    return {};
  }
  const allowed = parseAllowedOrigin(env.ALLOWED_ORIGIN); // hook: env-driven
  if (!allowed.includes(origin)) {
    return null; // caller must answer 403 "Origen no permitido."
  }
  return {
    'Access-Control-Allow-Origin': origin,
    'Vary': 'Origin',
  };
}

// API-PX07 preflight constants (fixed values, no reflection of request
// method/headers beyond the contract).
const PREFLIGHT_ALLOW_METHODS = 'GET, POST, OPTIONS';
const PREFLIGHT_ALLOW_HEADERS = 'Content-Type, Accept';
const PREFLIGHT_MAX_AGE_SECONDS = '600';

/** API-PX09: error contract — plain text, charset utf-8, message in es-ES. */
function textError(message, status, extraHeaders = {}) {
  return new Response(message, {
    status,
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      ...extraHeaders,
    },
  });
}

// -----------------------------------------------------------------------------
// Outgoing fetch timeout (NFR-PX01 / AC-PX15, T-PX05). Every upstream call
// (Steam OpenID verify, Steam /owned, Twitch token, IGDB upstream, Discogs
// upstream) goes through fetchWithTimeout: AbortController + setTimeout(10 s),
// with clearTimeout once the call completes. An abort rejects the pending
// fetch, so the existing per-route catch paths answer 502 with the contract
// message (NOT 504 — the tasks.md wording is a known typo; NFR-PX01 / AC-PX15
// in specs-delta.md is the source of truth). No uncaught exception escapes:
// the entry point `fetch` handler also keeps its generic catch (API-PX09).
// -----------------------------------------------------------------------------

const UPSTREAM_TIMEOUT_MS = 10000;

/**
 * fetch() wrapper enforcing the 10 s upstream budget (NFR-PX01). Rejects with
 * an AbortError on timeout so each caller's existing catch returns the 502
 * contract text for its route.
 */
async function fetchWithTimeout(input, init = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);
  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

// -----------------------------------------------------------------------------
// Steam / OpenID helpers (API-PX02, API-PX03, ALG-PX02 / API-PX08). Ported
// from cloudflare/steam-proxy-original.js to keep exact behavior and texts.
// -----------------------------------------------------------------------------

const STEAM_BASE = 'https://api.steampowered.com';
const STEAM_OPENID = 'https://steamcommunity.com/openid/login';
const OPENID_NS = 'http://specs.openid.net/auth/2.0';

/** OpenID callback URL of this Worker (no trailing slash on the origin). */
function callbackUrl(workerOrigin) {
  return `${workerOrigin.replace(/\/+$/, '')}/callback`;
}

/**
 * 302 target for `GET /login` (API-PX02). `openid.return_to` is always the
 * plain Worker callback URL: no user-supplied URL is echoed, so there is no
 * open-redirect vector.
 */
function buildLoginRedirect(workerOrigin) {
  const params = new URLSearchParams({
    'openid.ns': OPENID_NS,
    'openid.mode': 'checkid_setup',
    'openid.return_to': callbackUrl(workerOrigin),
    'openid.realm': workerOrigin.replace(/\/+$/, ''),
    'openid.identity': `${OPENID_NS}/identifier_select`,
    'openid.claimed_id': `${OPENID_NS}/identifier_select`,
  });
  return `${STEAM_OPENID}?${params.toString()}`;
}

/** First configured origin, or the Worker origin when the list is empty. */
function primaryOrigin(env, fallback) {
  const allowed = parseAllowedOrigin(env.ALLOWED_ORIGIN);
  return allowed.length > 0 ? allowed[0] : fallback;
}

/** API-PX08: normalize the GetOwnedGames payload (same mapping as original). */
function normalizeOwnedGames(data) {
  const games = Array.isArray(data?.response?.games) ? data.response.games : [];
  const normalized = games
    .filter((game) => game && typeof game.appid === 'number')
    .map((game) => ({
      appid: game.appid,
      name: game.name || `App ${game.appid}`,
      // Steam minutes -> decimal hours with one decimal ("134,7 h").
      playtimeHours:
        Math.round(((Number(game.playtime_forever) || 0) / 60) * 10) / 10,
      // rtime_last_played: epoch seconds; null when never played.
      lastPlayedAt:
        game.rtime_last_played && game.rtime_last_played > 0
          ? new Date(game.rtime_last_played * 1e3).toISOString().slice(0, 10)
          : null,
    }))
    .sort((a, b) => b.playtimeHours - a.playtimeHours);
  return { total: games.length, games: normalized };
}

/** API-PX01: health JSON for `GET /`. */
function health() {
  return Response.json({ ok: true, service: 'unified-proxy', routes: ROUTES });
}

// -----------------------------------------------------------------------------
// IGDB / Twitch token (API-PX05, API-PX10, REQ-PX03, SEC-PX06). The access
// token lives only in module memory (never in a response or a log, ALG-PX04)
// and is renewed after `expires_in - 60` seconds. A single in-flight promise
// guarantees one token request per window (AC-PX09).
// -----------------------------------------------------------------------------

const IGDB_BASE = 'https://api.igdb.com/v4';
const DISCOGS_BASE = 'https://api.discogs.com';
// Self-declared User-Agent required by the Discogs API (API-PX06).
const DISCOGS_USER_AGENT = 'PersonalTracker/1.0';
const TWITCH_TOKEN_URL = 'https://id.twitch.tv/oauth2/token';
const TOKEN_MARGIN_SECONDS = 60;
// Conservative cache window when Twitch omits or returns a non-finite
// `expires_in`, so the token is not re-fetched on every IGDB call.
const FALLBACK_TTL_SECONDS = 300;

let igdbToken = null;
let igdbTokenExpiresAt = 0;
let igdbTokenInFlight = null;

/**
 * Resolve a valid Twitch app access token, fetching one on demand.
 * Returns `null` when Twitch fails or omits `access_token` (API-PX10/AC-PX10).
 * Concurrent callers share the same in-flight promise (single-flight).
 */
function getIgdbToken(env) {
  if (igdbToken && Date.now() < igdbTokenExpiresAt) {
    return Promise.resolve(igdbToken);
  }
  if (igdbTokenInFlight) {
    return igdbTokenInFlight;
  }

  const pending = (async () => {
    try {
      const form = new URLSearchParams({
        client_id: env.IGDB_CLIENT_ID,
        client_secret: env.IGDB_CLIENT_SECRET,
        grant_type: 'client_credentials',
      });
      const res = await fetchWithTimeout(TWITCH_TOKEN_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: form.toString(),
      });
      if (!res.ok) {
        return null;
      }
      const data = await res.json();
      const accessToken =
        data && typeof data.access_token === 'string' ? data.access_token : '';
      if (!accessToken) {
        return null;
      }
      const expiresIn = Number(data.expires_in);
      const ttlSeconds = Number.isFinite(expiresIn)
        ? Math.max(0, expiresIn - TOKEN_MARGIN_SECONDS)
        : FALLBACK_TTL_SECONDS;
      igdbToken = accessToken;
      igdbTokenExpiresAt = Date.now() + ttlSeconds * 1000;
      return accessToken;
    } catch {
      // ALG-PX04: never log the error object or the token.
      return null;
    }
  })();

  igdbTokenInFlight = pending;
  const clear = () => {
    if (igdbTokenInFlight === pending) {
      igdbTokenInFlight = null;
    }
  };
  pending.then(clear, clear);
  return pending;
}

/**
 * API-PX05 passthrough: always POST to `https://api.igdb.com/v4/{path}`,
 * forwarding the body and query string verbatim, and returning the upstream
 * status/body with its Content-Type (NFR-PX04 / AC-PX25). SEC-PX06: only the
 * server-side Client-ID and Bearer token are attached; neither is reflected.
 */
async function handleIgdb(request, env, url) {
  // AC-PX10: validate the path BEFORE the env config check (mirror /owned).
  const subpath = url.pathname.slice('/igdb'.length).replace(/^\/+/, '');
  if (subpath === '') {
    return textError('Ruta IGDB no válida.', 400);
  }

  if (!env.IGDB_CLIENT_ID || !env.IGDB_CLIENT_SECRET) {
    return textError('Falta la configuración de IGDB en el Worker.', 500);
  }

  const accessToken = await getIgdbToken(env);
  if (!accessToken) {
    return textError('No se pudo autenticar con IGDB.', 502);
  }

  // Forward the request body verbatim (no re-serialisation, NFR-PX04).
  // If the client body cannot be read, fall back to an empty body and let the
  // upstream call decide the outcome (the upstream-only 502 text is reserved
  // for IGDB network failures).
  let bodyText = '';
  try {
    bodyText = await request.text();
  } catch {
    bodyText = '';
  }

  const upstreamUrl = new URL(`${IGDB_BASE}/${subpath}`);
  upstreamUrl.search = url.search;

  const headers = {
    'Client-ID': env.IGDB_CLIENT_ID,
    Authorization: `Bearer ${accessToken}`,
    'Content-Type': request.headers.get('Content-Type') || 'text/plain',
  };

  let upstream;
  try {
    upstream = await fetchWithTimeout(upstreamUrl.toString(), {
      method: 'POST',
      headers,
      body: bodyText,
    });
  } catch {
    return textError('No se pudo contactar con IGDB.', 502);
  }

  let responseText;
  try {
    responseText = await upstream.text();
  } catch {
    return textError('No se pudo contactar con IGDB.', 502);
  }

  const contentType =
    upstream.headers.get('Content-Type') || 'text/plain; charset=utf-8';
  const bodyAllowed =
    upstream.status !== 204 &&
    upstream.status !== 205 &&
    upstream.status !== 304;

  return new Response(bodyAllowed ? responseText : null, {
    status: upstream.status,
    headers: { 'Content-Type': contentType },
  });
}

/**
 * API-PX06 / ALG-PX03 passthrough: only the whitelisted Discogs paths are
 * accepted (`/database/search`, `/release/{id}`, `/releases/{id}` with a
 * numeric id). SEC-PX05: the path is validated before the upstream call and
 * before reading `env.DISCOGS_TOKEN`, so unknown paths cannot reach another
 * host or reveal whether the secret is configured (AC-PX11 / AC-PX12).
 * The token is only attached to the upstream request and is never reflected
 * in a response body or header (SEC-PX04 / ALG-PX04).
 */
async function handleDiscogs(request, env, url) {
  const path = url.pathname;
  const allowedPath = /^\/discogs\/(?:database\/search|releases?\/\d+)$/.test(
    path
  );
  if (!allowedPath) {
    return textError('Ruta Discogs no válida.', 400);
  }

  if (!['GET', 'POST', 'PUT', 'DELETE'].includes(request.method)) {
    return textError('Método no permitido.', 405);
  }

  const token =
    typeof env.DISCOGS_TOKEN === 'string' ? env.DISCOGS_TOKEN.trim() : '';
  if (!token) {
    return textError('Falta DISCOGS_TOKEN en el Worker.', 500);
  }

  // Forward the request body verbatim as text (NFR-PX04). GET carries no body.
  let bodyText = '';
  if (request.method !== 'GET') {
    try {
      bodyText = await request.text();
    } catch {
      bodyText = '';
    }
  }

  const headers = {
    Authorization: `Discogs token=${token}`,
    'User-Agent': DISCOGS_USER_AGENT,
  };
  const requestContentType = request.headers.get('Content-Type');
  if (requestContentType) {
    headers['Content-Type'] = requestContentType;
  }

  // API-PX06 / AC-PX11: drop the local `/discogs` prefix so the upstream is
  // `https://api.discogs.com` + subpath (same slice pattern as handleIgdb).
  const subpath = path.slice('/discogs'.length).replace(/^\/+/, '');
  const upstreamUrl = `${DISCOGS_BASE}/${subpath}${url.search}`;

  const init = { method: request.method, headers };
  if (request.method !== 'GET') {
    init.body = bodyText;
  }

  let upstream;
  try {
    upstream = await fetchWithTimeout(upstreamUrl, init);
  } catch {
    // SEC-PX04: never log the error object (it may embed the request URL).
    return textError('No se pudo contactar con Discogs.', 502);
  }

  let responseText;
  try {
    responseText = await upstream.text();
  } catch {
    return textError('No se pudo contactar con Discogs.', 502);
  }

  const contentType =
    upstream.headers.get('Content-Type') || 'text/plain; charset=utf-8';
  const bodyAllowed =
    upstream.status !== 204 &&
    upstream.status !== 205 &&
    upstream.status !== 304;

  // AC-PX12: upstream 401/404/429 are propagated with the same status.
  return new Response(bodyAllowed ? responseText : null, {
    status: upstream.status,
    headers: { 'Content-Type': contentType },
  });
}

/** Dispatch by path. Unknown routes => 404 "Ruta no encontrada." (API-PX09).
 * OPTIONS preflight (API-PX07) is handled in the `fetch` entry point before
 * this dispatcher runs, so `route` only deals with non-preflight methods. */
async function route(request, env, ctx) {
  const url = new URL(request.url);
  const path = url.pathname;

  if (path === '/') {
    if (request.method === 'GET') {
      return health();
    }
    return textError('Ruta no encontrada.', 404);
  }

  // Steam-backed routes (API-PX02..API-PX04): parity with the original Worker.
  if (path === '/login') {
    // API-PX02 / AC-PX03: `openid.return_to` is the Worker callback and
    // `openid.realm` is the first ALLOWED_ORIGIN. No user-supplied URL is
    // reflected, so a `return_to` query param cannot open a redirect.
    const workerOrigin = primaryOrigin(env, url.origin).replace(/\/+$/, '');
    return new Response(null, {
      status: 302,
      headers: {
        Location: buildLoginRedirect(workerOrigin),
        'Cache-Control': 'no-store',
      },
    });
  }

  if (path === '/callback') {
    // ALG-PX02: forward every openid.* param to Steam with
    // openid.mode=check_authentication and accept only is_valid:true.
    const params = new URLSearchParams();
    for (const [key, value] of url.searchParams) {
      if (key.startsWith('openid.')) {
        params.set(key, value);
      }
    }
    params.set('openid.mode', 'check_authentication');

    let verifyRes;
    try {
      // NFR-PX01: 10 s budget on the Steam OpenID verification call.
      verifyRes = await fetchWithTimeout(STEAM_OPENID, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: params.toString(),
      });
    } catch {
      return textError('No se pudo contactar con Steam.', 502);
    }

    if (!verifyRes.ok) {
      return textError('No se pudo contactar con Steam.', 502);
    }

    let verifyText;
    try {
      verifyText = await verifyRes.text();
    } catch {
      return textError('No se pudo contactar con Steam.', 502);
    }

    if (!/is_valid\s*:\s*true/.test(verifyText)) {
      return textError('No se pudo verificar la sesión de Steam.', 401);
    }

    const claimedId = url.searchParams.get('openid.claimed_id') || '';
    const match = /(\d{17})$/.exec(claimedId);
    if (!match) {
      return textError('SteamID64 no válido.', 400);
    }

    const target = primaryOrigin(env, url.origin).replace(/\/+$/, '');
    return new Response(null, {
      status: 302,
      headers: {
        Location: `${target}/#steamid=${encodeURIComponent(match[1])}`,
      },
    });
  }

  if (path === '/owned') {
    // ALG-PX01: trim and validate before any network call.
    const steamid = (url.searchParams.get('steamid') || '').trim();
    if (!/^\d{17}$/.test(steamid)) {
      return textError('SteamID64 no válido.', 400);
    }

    if (!env.STEAM_API_KEY) {
      return textError('Falta STEAM_API_KEY en el Worker.', 500);
    }

    const target =
      `${STEAM_BASE}/IPlayerService/GetOwnedGames/v1/` +
      `?key=${encodeURIComponent(env.STEAM_API_KEY)}` +
      `&steamid=${encodeURIComponent(steamid)}` +
      '&include_appinfo=true&include_played_free_games=true';

    let res;
    try {
      // NFR-PX01: 10 s budget; on abort the catch below answers the 502 text.
      res = await fetchWithTimeout(target);
    } catch {
      return textError('No se pudo contactar con Steam.', 502);
    }

    if (!res.ok) {
      return textError('Respuesta no válida de Steam.', 502);
    }

    let data;
    try {
      data = await res.json();
    } catch {
      return textError('Respuesta no válida de Steam.', 502);
    }

    // API-PX08: success shape is exactly { total, games: [...] }.
    return Response.json(normalizeOwnedGames(data), { status: 200 });
  }

  if (path === '/igdb' || path.startsWith('/igdb/')) {
    return handleIgdb(request, env, url);
  }

  if (path === '/discogs' || path.startsWith('/discogs/')) {
    return handleDiscogs(request, env, url);
  }

  return textError('Ruta no encontrada.', 404);
}

export default {
  /** Entry point: reads config from `env` on every request (SEC-PX01). */
  async fetch(request, env, ctx) {
    const cors = corsHeaders(request, env);
    if (cors === null) {
      // SEC-PX02 / AC-PX13 / D-PX09a: non-whitelisted (or unconfigured) origin
      // => 403 fail-closed, WITHOUT any Access-Control-Allow-Origin header.
      return textError('Origen no permitido.', 403);
    }

    if (request.method === 'OPTIONS') {
      // API-PX07 preflight (T-PX05), handled before the path dispatcher.
      // Without an `Origin` header it is not a CORS preflight: 404 like any
      // unrouted method (API-PX09 error contract).
      if (!cors['Access-Control-Allow-Origin']) {
        return textError('Ruta no encontrada.', 404);
      }
      // Allowed origin: 204, empty body, echo ACAO + Vary (from `cors`) plus
      // the fixed preflight headers of the contract.
      return new Response(null, {
        status: 204,
        headers: {
          ...cors,
          'Access-Control-Allow-Methods': PREFLIGHT_ALLOW_METHODS,
          'Access-Control-Allow-Headers': PREFLIGHT_ALLOW_HEADERS,
          'Access-Control-Max-Age': PREFLIGHT_MAX_AGE_SECONDS,
        },
      });
    }

    try {
      const response = await route(request, env, ctx);
      if (cors) {
        for (const [key, value] of Object.entries(cors)) {
          response.headers.set(key, value);
        }
      }
      return response;
    } catch (error) {
      // API-PX09: internal details are never leaked to the client.
      // SEC-PX04: never log the error object; fetch errors may embed URLs
      // with keys. Fixed message only, plus a non-sensitive error name.
      console.error(
        'unified-proxy: unhandled error',
        error && error.name ? `(${error.name})` : ''
      );
      return textError('Error interno del proxy.', 500, cors || {});
    }
  },
};
