/**
 * Unified proxy Cloudflare Worker — scaffolding for T-PX01 (issue #189).
 *
 * Plain ESM JavaScript: no bundler, no npm dependencies, no package.json
 * (REQ-PX01 / NFR-PX03 / D-PX01). Route skeletons live here; real handlers
 * arrive in T-PX02..T-PX05 (single writer per file, chained tasks).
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
 * CORS helpers (API-PX07 / SEC-PX02). Full preflight behaviour is completed
 * in T-PX05; the hooks below keep env-driven semantics from day one.
 * D-PX09a: fail-closed — an empty ALLOWED_ORIGIN never allows any origin.
 */
function corsHeaders(request, env) {
  const origin = request.headers.get('Origin');
  if (!origin) {
    // Same-origin / curl style requests: no CORS headers at all.
    return {};
  }
  const allowed = parseAllowedOrigin(env.ALLOWED_ORIGIN); // hook: env-driven
  if (!allowed.includes(origin)) {
    return null; // caller must answer 403 "Origen no permitido." (T-PX05)
  }
  return {
    'Access-Control-Allow-Origin': origin,
    'Vary': 'Origin',
  };
}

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

/** API-PX01: health JSON for `GET /`. */
function health() {
  return Response.json({ ok: true, service: 'unified-proxy', routes: ROUTES });
}

/** Dispatch by path. Unknown routes => 404 "Ruta no encontrada." (API-PX09). */
async function route(request, env, ctx) {
  const url = new URL(request.url);
  const path = url.pathname;

  if (request.method === 'OPTIONS') {
    // TODO(T-PX05): preflight per API-PX07 / SEC-PX02 (204 + Allow-Methods,
    // Allow-Headers, Max-Age, Vary; 403 when the origin is not allowed).
    return textError('Ruta no encontrada.', 404);
  }

  if (path === '/') {
    if (request.method === 'GET') {
      return health();
    }
    return textError('Ruta no encontrada.', 404);
  }

  // Steam-backed routes (API-PX02..API-PX04): parity with the original
  // Worker is implemented in T-PX02. Stubs keep the dispatch shape stable.
  if (path === '/login') {
    // TODO(T-PX02): 302 to Steam OpenID login, reading env hooks below.
    return textError('Ruta no encontrada.', 404);
  }

  if (path === '/callback') {
    // TODO(T-PX02): validate OpenID return_to + sig via env.STEAM_API_KEY.
    return textError('Ruta no encontrada.', 404);
  }

  if (path === '/owned') {
    // TODO(T-PX02): GET/IPlayerService/GetOwnedGames; normalize to
    // { total, games: [{ appid, name, playtimeHours, lastPlayedAt }] }.
    return textError('Ruta no encontrada.', 404);
  }

  if (path === '/igdb' || path.startsWith('/igdb/')) {
    // TODO(T-PX03): always POST upstream to
    // https://api.igdb.com/v4/{path} using env.IGDB_CLIENT_ID and the OAuth
    // bearer token fetched with env.IGDB_CLIENT_SECRET (D-PX09b, API-PX05).
    return textError('Ruta no encontrada.', 404);
  }

  if (path === '/discogs' || path.startsWith('/discogs/')) {
    // TODO(T-PX04): whitelist per ALG-PX03 (/database/search, /release/{id},
    // /releases/{id}) forwarding Authorization: Discogs token=env.DISCOGS_TOKEN
    // (API-PX06).
    return textError('Ruta no encontrada.', 404);
  }

  return textError('Ruta no encontrada.', 404);
}

export default {
  /** Entry point: reads config from `env` on every request (SEC-PX01). */
  async fetch(request, env, ctx) {
    const cors = corsHeaders(request, env);
    if (cors === null) {
      return textError('Origen no permitido.', 403);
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
