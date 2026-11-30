// =============================================================
// Unified Cloudflare Worker suite (T-PX08, issue #196 / AC-PX19).
//
// Offline by construction (REQ-PX10): the Worker module from
// `cloudflare/proxy/src/index.js` is imported as ESM with a `?v=N`
// cache-busting query, `globalThis.fetch` is replaced by a fake that
// records every upstream call, and no test touches the real network.
// Covered here: AC-PX02..AC-PX15 (Steam routes, IGDB + token cache,
// Discogs whitelist, CORS fail-closed, secret hygiene, timeouts).
//
// Worker messages are Spanish (contract); identifiers and comments in
// this file are English.
// =============================================================

import assert from "node:assert/strict";
import test from "node:test";

import {
  ALLOWED_ORIGIN_LIST,
  assertTextError,
  callWorker,
  captureConsole,
  FORBIDDEN_ORIGIN,
  installFakeClock,
  installFetchMock,
  loadWorker,
  makeEnv,
  ownedGamesPayload,
  PRIMARY_ORIGIN,
  SECONDARY_ORIGIN,
  SECRETS,
  steamGame,
  twitchTokenResponse,
  TWITCH_ACCESS_TOKEN,
} from "./helpers.mjs";

const STEAMID = "76561198000000001";
const OPENID_NS = "http://specs.openid.net/auth/2.0";
const OPENID_LOGIN = "https://steamcommunity.com/openid/login";
const HEALTH_ROUTES = [
  "GET /",
  "GET /login",
  "GET /callback",
  "GET /owned",
  "ANY /igdb/*",
  "ANY /discogs/*",
];

/** `throw` handler: proves a route never reaches the network. */
function noNetwork() {
  return () => {
    throw new Error("no network allowed in tests");
  };
}

/** OpenID callback query string for `/callback` (ALG-PX02). */
function callbackPath(overrides = {}) {
  const params = new URLSearchParams({
    "openid.ns": OPENID_NS,
    "openid.mode": "id_res",
    "openid.op_endpoint": OPENID_LOGIN,
    "openid.claimed_id": `${OPENID_LOGIN.replace("/openid/login", "/openid/id")}/${STEAMID}`,
    "openid.identity": `${OPENID_LOGIN.replace("/openid/login", "/openid/id")}/${STEAMID}`,
    "openid.return_to": `${PRIMARY_ORIGIN}/callback`,
    "openid.response_nonce": "2026-11-30T00:00:00Z",
    "openid.assoc_handle": "handle",
    ...overrides,
  });
  return `/callback?${params.toString()}`;
}

const SECRETS_VALUES = [...Object.values(SECRETS), TWITCH_ACCESS_TOKEN];

function assertNoSecret(text, where) {
  for (const secret of SECRETS_VALUES) {
    assert.ok(
      !String(text).includes(secret),
      `${where} must not contain the secret value "${secret}"`
    );
  }
}

// -------------------------------------------------------------
// AC-PX02 (API-PX01) — health JSON and 404 for unknown routes
// -------------------------------------------------------------

test("AC-PX02 · GET / answers the health JSON and unknown routes answer 404 Ruta no encontrada.", async (t) => {
  const worker = await loadWorker();
  const calls = installFetchMock(noNetwork());
  t.after(() => calls.restore());

  const health = await callWorker(worker, makeEnv(), "/");
  assert.equal(health.status, 200);
  assert.match(health.headers.get("Content-Type"), /application\/json/);

  const body = await health.json();
  assert.equal(body.ok, true);
  assert.equal(body.service, "unified-proxy");
  assert.deepEqual(body.routes, HEALTH_ROUTES);
  assert.equal(calls.length, 0, "health must not touch the network");

  const missing = await callWorker(worker, makeEnv(), "/desconocida");
  assert.equal(missing.status, 404);
  await assertTextError(missing, 404, "Ruta no encontrada.");

  const wrongMethod = await callWorker(worker, makeEnv(), "/", {
    method: "POST",
  });
  assert.equal(wrongMethod.status, 404);
  await assertTextError(wrongMethod, 404, "Ruta no encontrada.");

  assert.equal(calls.length, 0, "no upstream call for routing errors");
});

// -------------------------------------------------------------
// AC-PX03 (API-PX02) — /login 302 with the OpenID parameters
// -------------------------------------------------------------

test("AC-PX03 · GET /login answers 302 with the OpenID parameters of the contract", async (t) => {
  const worker = await loadWorker();
  const calls = installFetchMock(noNetwork());
  t.after(() => calls.restore());

  const res = await callWorker(worker, makeEnv(), "/login");
  assert.equal(res.status, 302);

  const location = new URL(res.headers.get("Location"));
  assert.equal(location.origin + location.pathname, OPENID_LOGIN);
  assert.equal(location.searchParams.get("openid.ns"), OPENID_NS);
  assert.equal(location.searchParams.get("openid.mode"), "checkid_setup");
  assert.equal(
    location.searchParams.get("openid.return_to"),
    `${PRIMARY_ORIGIN}/callback`
  );
  assert.equal(location.searchParams.get("openid.realm"), PRIMARY_ORIGIN);
  assert.ok(location.searchParams.get("openid.identity"));
  assert.ok(location.searchParams.get("openid.claimed_id"));
  assert.equal(calls.length, 0, "/login is a pure redirect");
});

// -------------------------------------------------------------
// AC-PX04 (API-PX03, ALG-PX02) — /callback valid, 401 and 400
// -------------------------------------------------------------

test("AC-PX04 · a valid OpenID callback redirects to {origin}/#steamid={id}", async (t) => {
  const worker = await loadWorker();
  const calls = installFetchMock(
    () => new Response(`ns:${OPENID_NS}\nis_valid:true\n`)
  );
  t.after(() => calls.restore());

  const res = await callWorker(worker, makeEnv(), callbackPath());

  assert.equal(res.status, 302);
  assert.equal(res.headers.get("Location"), `${PRIMARY_ORIGIN}/#steamid=${STEAMID}`);
  assert.equal(calls.length, 1, "one Steam verification call");
  assert.equal(calls[0].url, OPENID_LOGIN);
  assert.equal(calls[0].init.method, "POST");
  assert.equal(
    calls[0].init.headers["Content-Type"],
    "application/x-www-form-urlencoded"
  );
  assert.match(calls[0].init.body, /openid\.mode=check_authentication/);
});

test("AC-PX04 · is_valid:false answers 401 with the Spanish session message", async (t) => {
  const worker = await loadWorker();
  const calls = installFetchMock(() => new Response("is_valid:false\n"));
  t.after(() => calls.restore());

  const res = await callWorker(worker, makeEnv(), callbackPath());
  await assertTextError(res, 401, "No se pudo verificar la sesión de Steam.");
  assert.equal(calls.length, 1);
});

test("AC-PX04 · a claimed_id without 17 digits answers 400 SteamID64 no válido.", async (t) => {
  const worker = await loadWorker();
  const calls = installFetchMock(() => new Response("is_valid:true\n"));
  t.after(() => calls.restore());

  const res = await callWorker(
    worker,
    makeEnv(),
    callbackPath({
      "openid.claimed_id": "https://steamcommunity.com/openid/id/not-a-steamid",
      "openid.identity": "https://steamcommunity.com/openid/id/not-a-steamid",
    })
  );
  await assertTextError(res, 400, "SteamID64 no válido.");
  assert.equal(calls.length, 1, "Steam is verified before parsing the id");
});

// -------------------------------------------------------------
// AC-PX05 (API-PX04, ALG-PX01) — /owned validation before the network
// -------------------------------------------------------------

test("AC-PX05 · /owned without steamid or with 16/18 digits answers 400 with zero Steam calls", async (t) => {
  const worker = await loadWorker();
  const calls = installFetchMock(noNetwork());
  t.after(() => calls.restore());

  const env = makeEnv();
  const paths = [
    "/owned",
    "/owned?steamid=",
    "/owned?steamid=1234567890123456", // 16 digits
    "/owned?steamid=123456789012345678", // 18 digits
  ];

  for (const path of paths) {
    const res = await callWorker(worker, env, path);
    await assertTextError(res, 400, "SteamID64 no válido.");
  }

  assert.equal(calls.length, 0, "validation happens before any Steam call");
});

test("AC-PX05 · a valid 17-digit steamid performs one GetOwnedGames call", async (t) => {
  const worker = await loadWorker();
  const calls = installFetchMock((url) => {
    if (url.includes("IPlayerService/GetOwnedGames/v1")) {
      return Response.json(ownedGamesPayload([steamGame()]));
    }
    throw new Error(`unexpected fetch: ${url}`);
  });
  t.after(() => calls.restore());

  const res = await callWorker(
    worker,
    makeEnv(),
    `/owned?steamid=${STEAMID}`
  );

  assert.equal(res.status, 200);
  assert.equal(calls.length, 1, "exactly one Steam call");

  const upstream = new URL(calls[0].url);
  assert.equal(upstream.origin, "https://api.steampowered.com");
  assert.equal(upstream.pathname, "/IPlayerService/GetOwnedGames/v1/");
  assert.equal(upstream.searchParams.get("key"), SECRETS.STEAM_API_KEY);
  assert.equal(upstream.searchParams.get("steamid"), STEAMID);
  assert.equal(upstream.searchParams.get("include_appinfo"), "true");

  const body = await res.json();
  assert.equal(body.total, 1);
  assert.equal(body.games.length, 1);
});

// -------------------------------------------------------------
// AC-PX06 (API-PX08) — normalization of the Steam payload
// -------------------------------------------------------------

test("AC-PX06 · 90 minutes become 1.5 h with an ISO date and missing games become {total:0}", async (t) => {
  const worker = await loadWorker();
  let payload = ownedGamesPayload([
    steamGame({
      appid: 10,
      name: "Nine",
      playtime_forever: 90,
      rtime_last_played: 1700000000,
    }),
    steamGame({
      appid: 20,
      name: "Zero",
      playtime_forever: 0,
      rtime_last_played: 0,
    }),
    steamGame({
      appid: 30,
      name: "Half",
      playtime_forever: 60,
      rtime_last_played: 0,
    }),
  ]);
  const calls = installFetchMock(() => Response.json(payload));
  t.after(() => calls.restore());

  const env = makeEnv();
  const res = await callWorker(worker, env, `/owned?steamid=${STEAMID}`);
  const body = await res.json();

  assert.equal(body.total, 3, "total counts every game returned by Steam");
  assert.deepEqual(body.games[0], {
    appid: 10,
    name: "Nine",
    playtimeHours: 1.5,
    lastPlayedAt: "2023-11-14",
  });
  assert.deepEqual(body.games[1], {
    appid: 30,
    name: "Half",
    playtimeHours: 1,
    lastPlayedAt: null,
  });
  assert.deepEqual(body.games[2], {
    appid: 20,
    name: "Zero",
    playtimeHours: 0,
    lastPlayedAt: null,
  });

  // Steam without `games` ⇒ { total: 0, games: [] }.
  payload = { response: {} };
  const empty = await callWorker(worker, env, `/owned?steamid=${STEAMID}`);
  assert.deepEqual(await empty.json(), { total: 0, games: [] });
  assert.equal(calls.length, 2);
});

// -------------------------------------------------------------
// AC-PX07 (API-PX04, SEC-PX01) — missing key 500, network failure 502
// -------------------------------------------------------------

test("AC-PX07 · without STEAM_API_KEY /owned answers 500 naming the variable but no secret value", async (t) => {
  const worker = await loadWorker();
  const calls = installFetchMock(noNetwork());
  t.after(() => calls.restore());

  const res = await callWorker(
    worker,
    makeEnv({ STEAM_API_KEY: "" }),
    `/owned?steamid=${STEAMID}`
  );

  const text = await assertTextError(
    res,
    500,
    "Falta STEAM_API_KEY en el Worker."
  );
  assert.equal(calls.length, 0, "no Steam call without a key");
  assertNoSecret(text, "the 500 body");
});

test("AC-PX07 · a Steam network failure answers 502 No se pudo contactar con Steam.", async (t) => {
  const worker = await loadWorker();
  const calls = installFetchMock(() => {
    throw new TypeError("fetch failed");
  });
  t.after(() => calls.restore());

  const res = await callWorker(worker, makeEnv(), `/owned?steamid=${STEAMID}`);
  const text = await assertTextError(res, 502, "No se pudo contactar con Steam.");
  assert.equal(calls.length, 1);
  assertNoSecret(text, "the 502 body");
});

// -------------------------------------------------------------
// AC-PX08 (API-PX05, SEC-PX06) — IGDB passthrough
// -------------------------------------------------------------

test("AC-PX08 · POST /igdb/games forwards POST, body, Client-ID and Bearer without leaking the token", async (t) => {
  const worker = await loadWorker();
  const apicalypse = 'fields:name,platforms; limit:50; where:rating > 90;';
  const upstreamBody = '{"id":10,"name":"Juego"}';
  const calls = installFetchMock((url) => {
    if (url.startsWith("https://id.twitch.tv/oauth2/token")) {
      return twitchTokenResponse();
    }
    if (url.startsWith("https://api.igdb.com/v4/games")) {
      return new Response(upstreamBody, {
        status: 201,
        headers: { "Content-Type": "application/json" },
      });
    }
    throw new Error(`unexpected fetch: ${url}`);
  });
  t.after(() => calls.restore());

  const res = await callWorker(worker, makeEnv(), "/igdb/games?fields=name", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: apicalypse,
  });

  const twitchCalls = calls.filter((call) =>
    call.url.startsWith("https://id.twitch.tv")
  );
  const igdbCalls = calls.filter((call) =>
    call.url.startsWith("https://api.igdb.com")
  );
  assert.equal(twitchCalls.length, 1, "one token request");
  assert.equal(igdbCalls.length, 1, "one IGDB upstream call");

  const upstream = igdbCalls[0];
  assert.equal(upstream.init.method, "POST", "always POST (D-PX09b)");
  assert.equal(upstream.init.body, apicalypse, "body forwarded verbatim");
  assert.equal(
    new URL(upstream.url).search,
    "?fields=name",
    "query string forwarded"
  );
  assert.equal(upstream.init.headers["Client-ID"], SECRETS.IGDB_CLIENT_ID);
  assert.equal(
    upstream.init.headers.Authorization,
    `Bearer ${TWITCH_ACCESS_TOKEN}`
  );
  assert.equal(upstream.init.headers["Content-Type"], "application/json");

  assert.equal(res.status, 201, "upstream status preserved");
  const raw = await res.text();
  assert.equal(raw, upstreamBody, "body passed byte to byte");
  assertNoSecret(raw, "the IGDB body");

  // SEC-PX06: the client never receives the Twitch access token.
  assert.ok(!raw.includes(TWITCH_ACCESS_TOKEN));
  assert.ok(!raw.includes(SECRETS.IGDB_CLIENT_SECRET));
});

// -------------------------------------------------------------
// AC-PX09 (API-PX10) — one token call per window, renewed on expiry
// -------------------------------------------------------------

test("AC-PX09 · five IGDB calls share one token and a new one is fetched only after expires_in - 60 s", async (t) => {
  const clock = installFakeClock(1_700_000_000_000);
  t.after(() => clock.restore());

  const worker = await loadWorker();
  const calls = installFetchMock((url) => {
    if (url.startsWith("https://id.twitch.tv/oauth2/token")) {
      return twitchTokenResponse({ expiresIn: 3600 });
    }
    if (url.startsWith("https://api.igdb.com/v4/games")) {
      return new Response('{"id":1}', {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    throw new Error(`unexpected fetch: ${url}`);
  });
  t.after(() => calls.restore());

  const env = makeEnv();
  const callIgdb = () =>
    callWorker(worker, env, "/igdb/games", {
      method: "POST",
      body: "fields:name",
    });

  for (let index = 0; index < 5; index += 1) {
    const res = await callIgdb();
    assert.equal(res.status, 200);
  }

  const tokenCalls = () =>
    calls.filter((call) => call.url.startsWith("https://id.twitch.tv"));
  const igdbCalls = () =>
    calls.filter((call) => call.url.startsWith("https://api.igdb.com"));

  assert.equal(igdbCalls().length, 5, "five IGDB upstream calls");
  assert.equal(tokenCalls().length, 1, "a single token request (cached)");
  const firstTokenAt = tokenCalls()[0].at;

  // Still inside the window: expires_in 3600 - margin 60 = 3540 s.
  clock.advance(3_539_000);
  await callIgdb();
  assert.equal(tokenCalls().length, 1, "cached token still valid");

  // Past the margin: renew exactly once, driven by the fake clock.
  clock.advance(2_000);
  await callIgdb();
  assert.equal(tokenCalls().length, 2, "renewed after the 60 s margin");
  assert.equal(
    tokenCalls()[1].at - firstTokenAt,
    3_541_000,
    "expiry measured with the recorded fetch timestamps, no real timer"
  );
  assert.equal(igdbCalls().length, 7);
});

// -------------------------------------------------------------
// AC-PX10 (API-PX05) — IGDB route errors
// -------------------------------------------------------------

test("AC-PX10 · /igdb without a path answers 400 Ruta IGDB no válida.", async (t) => {
  const worker = await loadWorker();
  const calls = installFetchMock(noNetwork());
  t.after(() => calls.restore());

  for (const path of ["/igdb", "/igdb/"]) {
    const res = await callWorker(worker, makeEnv(), path, {
      method: "POST",
      body: "fields:name",
    });
    await assertTextError(res, 400, "Ruta IGDB no válida.");
  }

  assert.equal(calls.length, 0, "path validated before any upstream call");
});

test("AC-PX10 · without IGDB secrets the Worker answers 500 before calling Twitch", async (t) => {
  const worker = await loadWorker();
  const calls = installFetchMock(noNetwork());
  t.after(() => calls.restore());

  const res = await callWorker(
    worker,
    makeEnv({ IGDB_CLIENT_ID: "", IGDB_CLIENT_SECRET: "" }),
    "/igdb/games",
    { method: "POST", body: "fields:name" }
  );

  await assertTextError(
    res,
    500,
    "Falta la configuración de IGDB en el Worker."
  );
  assert.equal(calls.length, 0, "no token request without configuration");
});

test("AC-PX10 · a Twitch error answers 502 No se pudo autenticar con IGDB.", async (t) => {
  const worker = await loadWorker();
  let tokenResponse = twitchTokenResponse({ status: 500 });
  const calls = installFetchMock((url) => {
    if (url.startsWith("https://id.twitch.tv/oauth2/token")) {
      return tokenResponse;
    }
    throw new Error(`unexpected fetch: ${url}`);
  });
  t.after(() => calls.restore());

  const env = makeEnv();
  const igdb = (init) => callWorker(worker, env, "/igdb/games", init);

  const failing = await igdb({ method: "POST", body: "fields:name" });
  await assertTextError(failing, 502, "No se pudo autenticar con IGDB.");

  // Twitch answering 200 without `access_token` is also a 502.
  tokenResponse = twitchTokenResponse({ accessToken: "" });
  const empty = await igdb({ method: "POST", body: "fields:name" });
  await assertTextError(empty, 502, "No se pudo autenticar con IGDB.");
});

// -------------------------------------------------------------
// AC-PX11 (API-PX06, ALG-PX03, SEC-PX05) — Discogs whitelist + passthrough
// -------------------------------------------------------------

test("AC-PX11 · whitelisted Discogs paths get the token header and pass the body through byte to byte", async (t) => {
  const worker = await loadWorker();
  const upstreamBody = '{"results":[],"warnings":["añadí — ¿ok? ✔"]}';
  const calls = installFetchMock((url) => {
    assert.ok(
      url.startsWith("https://api.discogs.com/"),
      `unexpected upstream: ${url}`
    );
    return new Response(upstreamBody, {
      status: 200,
      headers: { "Content-Type": "application/json; charset=utf-8" },
    });
  });
  t.after(() => calls.restore());

  const env = makeEnv();
  const search = await callWorker(
    worker,
    env,
    "/discogs/database/search?q=Pink+Floyd&type=release"
  );

  assert.equal(search.status, 200);
  assert.equal(await search.text(), upstreamBody, "byte to byte");
  assert.equal(
    search.headers.get("Content-Type"),
    "application/json; charset=utf-8"
  );

  const first = calls[0];
  assert.equal(
    first.url,
    "https://api.discogs.com/database/search?q=Pink+Floyd&type=release"
  );
  assert.equal(first.init.method, "GET");
  assert.equal(
    first.init.headers.Authorization,
    `Discogs token=${SECRETS.DISCOGS_TOKEN}`
  );
  assert.equal(first.init.headers["User-Agent"], "PersonalTracker/1.0");

  // Parity path (/release/{id}) and the app path (/releases/{id}).
  for (const path of ["/discogs/release/123", "/discogs/releases/123"]) {
    const res = await callWorker(worker, env, path);
    assert.equal(res.status, 200, `${path} is whitelisted`);
  }
  assert.equal(calls.length, 3);
  assert.equal(new URL(calls[1].url).pathname, "/release/123");
  assert.equal(new URL(calls[2].url).pathname, "/releases/123");
});

test("AC-PX11 · non-whitelisted Discogs paths answer 400 with zero upstream calls and other methods 405", async (t) => {
  const worker = await loadWorker();
  const calls = installFetchMock(noNetwork());
  t.after(() => calls.restore());

  const env = makeEnv();
  const forbiddenPaths = [
    "/discogs",
    "/discogs/",
    "/discogs/users/algo",
    "/discogs/release/abc",
    "/discogs/database/searchX",
  ];

  for (const path of forbiddenPaths) {
    const res = await callWorker(worker, env, path);
    await assertTextError(res, 400, "Ruta Discogs no válida.");
  }

  // Method whitelist (ALG-PX03): only GET/POST/PUT/DELETE.
  const patched = await callWorker(worker, env, "/discogs/database/search", {
    method: "PATCH",
    body: "{}",
  });
  await assertTextError(patched, 405, "Método no permitido.");

  assert.equal(calls.length, 0, "no upstream call for rejected requests");
});

// -------------------------------------------------------------
// AC-PX12 (API-PX06, API-PX09) — upstream statuses propagate, 500 without token
// -------------------------------------------------------------

test("AC-PX12 · Discogs 404, 401 and 429 propagate with the same status and body", async (t) => {
  const worker = await loadWorker();
  let upstreamStatus = 404;
  const calls = installFetchMock(
    () =>
      new Response(`upstream-body-${upstreamStatus}`, {
        status: upstreamStatus,
        headers: { "Content-Type": "text/plain; charset=utf-8" },
      })
  );
  t.after(() => calls.restore());

  const env = makeEnv();
  for (const status of [404, 401, 429]) {
    upstreamStatus = status;
    const res = await callWorker(worker, env, "/discogs/database/search?q=x");
    assert.equal(res.status, status, `status ${status} is not rewritten`);
    assert.equal(await res.text(), `upstream-body-${status}`);
    assert.equal(
      res.headers.get("Content-Type"),
      "text/plain; charset=utf-8"
    );
  }
  assert.equal(calls.length, 3);
});

test("AC-PX12 · without DISCOGS_TOKEN the Worker answers 500 before calling Discogs", async (t) => {
  const worker = await loadWorker();
  const calls = installFetchMock(noNetwork());
  t.after(() => calls.restore());

  const res = await callWorker(
    worker,
    makeEnv({ DISCOGS_TOKEN: "" }),
    "/discogs/database/search?q=x"
  );

  await assertTextError(res, 500, "Falta DISCOGS_TOKEN en el Worker.");
  assert.equal(calls.length, 0, "no upstream call without the token");
});

// -------------------------------------------------------------
// AC-PX13 (SEC-PX02, SEC-PX03, API-PX07) — CORS
// -------------------------------------------------------------

test("AC-PX13 · an allowed origin is echoed exactly with Vary: Origin", async (t) => {
  const worker = await loadWorker();
  const calls = installFetchMock(noNetwork());
  t.after(() => calls.restore());

  const res = await callWorker(worker, makeEnv(), "/", {
    headers: { Origin: SECONDARY_ORIGIN },
  });

  assert.equal(res.status, 200);
  const acao = res.headers.get("Access-Control-Allow-Origin");
  assert.ok(
    [PRIMARY_ORIGIN, SECONDARY_ORIGIN].includes(acao),
    "SEC-PX02: a single configured origin, never a wildcard"
  );
  assert.notEqual(
    acao,
    ALLOWED_ORIGIN_LIST,
    "the whole configured list is never echoed"
  );
  assert.equal(
    acao,
    SECONDARY_ORIGIN,
    "exact echo of the second entry of ALLOWED_ORIGIN"
  );
  assert.equal(res.headers.get("Vary"), "Origin");
  assert.equal(calls.length, 0);
});

test("AC-PX13 · a forbidden origin answers 403 without any CORS header", async (t) => {
  const worker = await loadWorker();
  const calls = installFetchMock(noNetwork());
  t.after(() => calls.restore());

  const res = await callWorker(
    worker,
    makeEnv(),
    `/owned?steamid=${STEAMID}`,
    { headers: { Origin: FORBIDDEN_ORIGIN } }
  );

  await assertTextError(res, 403, "Origen no permitido.");
  assert.equal(res.headers.get("Access-Control-Allow-Origin"), null);
  assert.equal(calls.length, 0, "rejected before dispatching the route");
});

test("AC-PX13 · OPTIONS from an allowed origin answers 204 with the preflight headers", async (t) => {
  const worker = await loadWorker();
  const calls = installFetchMock(noNetwork());
  t.after(() => calls.restore());

  const res = await callWorker(worker, makeEnv(), "/owned", {
    method: "OPTIONS",
    headers: { Origin: SECONDARY_ORIGIN },
  });

  assert.equal(res.status, 204);
  assert.equal(await res.text(), "");
  assert.equal(res.headers.get("Access-Control-Allow-Origin"), SECONDARY_ORIGIN);
  assert.equal(res.headers.get("Vary"), "Origin");
  assert.equal(
    res.headers.get("Access-Control-Allow-Methods"),
    "GET, POST, OPTIONS"
  );
  assert.equal(
    res.headers.get("Access-Control-Allow-Headers"),
    "Content-Type, Accept"
  );
  assert.equal(res.headers.get("Access-Control-Max-Age"), "600");
  assert.equal(calls.length, 0);
});

test("AC-PX13 · without ALLOWED_ORIGIN the Worker fails closed (403 with Origin)", async (t) => {
  const worker = await loadWorker();
  const calls = installFetchMock(noNetwork());
  t.after(() => calls.restore());

  const env = makeEnv({ ALLOWED_ORIGIN: "" });

  const blocked = await callWorker(worker, env, "/", {
    headers: { Origin: PRIMARY_ORIGIN },
  });
  await assertTextError(blocked, 403, "Origen no permitido.");
  assert.equal(blocked.headers.get("Access-Control-Allow-Origin"), null);

  // Same-origin traffic without an Origin header still works (D-PX09a).
  const plain = await callWorker(worker, env, "/");
  assert.equal(plain.status, 200);
  assert.equal(calls.length, 0);
});

// -------------------------------------------------------------
// AC-PX14 (SEC-PX04, NFR-PX02) — no secret value in bodies or logs
// -------------------------------------------------------------

test("AC-PX14 · no response body and no log line ever contains a secret value", async (t) => {
  const worker = await loadWorker();
  const consoleCapture = captureConsole();
  t.after(() => consoleCapture.restore());

  const failingFetch = installFetchMock(() => {
    throw new TypeError("fetch failed");
  });
  t.after(() => failingFetch.restore());

  const bodies = [];
  const collect = async (response) => {
    bodies.push({ status: response.status, body: await response.text() });
  };

  const env = makeEnv();
  await collect(await callWorker(worker, env, "/"));
  await collect(await callWorker(worker, env, "/desconocida"));
  await collect(await callWorker(worker, env, "/owned"));
  // The 500 may NAME the variable, but never print its value.
  await collect(
    await callWorker(
      worker,
      makeEnv({ STEAM_API_KEY: "" }),
      `/owned?steamid=${STEAMID}`
    )
  );
  await collect(await callWorker(worker, env, `/owned?steamid=${STEAMID}`));
  await collect(
    await callWorker(worker, env, "/igdb/games", {
      method: "POST",
      body: "fields:name",
    })
  );
  await collect(
    await callWorker(worker, env, "/discogs/database/search?q=x")
  );
  await collect(await callWorker(worker, env, "/login"));

  for (const { status, body } of bodies) {
    assertNoSecret(body, `the ${status} body`);
  }

  // The Worker stays silent while handling ordinary errors (SEC-PX04).
  assert.equal(
    consoleCapture.lines.filter((line) => line.includes("unified-proxy"))
      .length,
    0,
    "no Worker log line during normal error handling"
  );

  // Force the generic catch: the single log line must stay clean too.
  failingFetch.restore();
  const brokenUpstream = installFetchMock(() => ({
    text: async () => "upstream",
    headers: null,
  }));
  t.after(() => brokenUpstream.restore());

  const broken = await callWorker(
    worker,
    env,
    "/discogs/database/search?q=x"
  );
  assert.equal(broken.status, 500);
  assert.equal(await broken.text(), "Error interno del proxy.");
  assert.ok(
    consoleCapture.lines.some((line) =>
      line.includes("unified-proxy: unhandled error")
    ),
    "the generic catch logs a fixed message"
  );
  for (const line of consoleCapture.lines) {
    assertNoSecret(line, "a console line");
  }
});

// -------------------------------------------------------------
// AC-PX15 (NFR-PX01) — 10 s upstream timeout ⇒ 502, never a raw throw
// -------------------------------------------------------------

test("AC-PX15 · a stalled upstream answers 502 with the contract text on every route", async (t) => {
  const worker = await loadWorker();
  const abortError = () =>
    Object.assign(new Error("The operation was aborted."), {
      name: "AbortError",
    });

  const calls = installFetchMock((url) => {
    // The token endpoint answers so the failure happens at the IGDB hop.
    if (url.startsWith("https://id.twitch.tv/oauth2/token")) {
      return twitchTokenResponse();
    }
    throw abortError();
  });
  t.after(() => calls.restore());

  const env = makeEnv();

  const steam = await callWorker(worker, env, `/owned?steamid=${STEAMID}`);
  await assertTextError(steam, 502, "No se pudo contactar con Steam.");

  const igdb = await callWorker(worker, env, "/igdb/games", {
    method: "POST",
    body: "fields:name",
  });
  await assertTextError(igdb, 502, "No se pudo contactar con IGDB.");

  const discogs = await callWorker(
    worker,
    env,
    "/discogs/database/search?q=x"
  );
  await assertTextError(discogs, 502, "No se pudo contactar con Discogs.");

  // Every outgoing call carries the 10 s AbortSignal (NFR-PX01 wiring).
  // Exact count: 1 Steam + 1 Twitch token + 1 IGDB + 1 Discogs upstream.
  assert.equal(calls.length, 4, "one upstream call per expected hop");
  for (const call of calls) {
    assert.ok(
      call.init.signal instanceof AbortSignal,
      `missing AbortSignal on ${call.url}`
    );
  }
});
