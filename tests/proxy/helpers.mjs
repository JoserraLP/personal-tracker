// =============================================================
// Shared helpers for the unified Cloudflare Worker suite
// (`cloudflare/proxy/src/index.js`). No external dependencies:
// `node:test`, the built-in `Request`/`Response` constructors and a
// fake `globalThis.fetch`, so every test runs offline (REQ-PX10 /
// AC-PX19). Pattern mirrors `tests/vinyls/helpers.mjs`: the Worker is
// imported as ESM with a `?v=N` query to bust the module cache, and
// `restore()` puts the pristine `fetch` back (NFR-V07 style hygiene).
// =============================================================

import assert from "node:assert/strict";

/** Pristine `fetch` captured once so `restore()` never chains mocks. */
const originalGlobalFetch = globalThis.fetch;

let workerLoadCount = 0;

/** Origin used for every request under test (the Worker under test). */
export const WORKER_ORIGIN = "https://proxy.test.example";

/** SEC-PX03 list: space after the comma, trimming is part of the contract. */
export const ALLOWED_ORIGIN_LIST =
  "https://usuario.github.io, http://localhost:5500";
export const PRIMARY_ORIGIN = "https://usuario.github.io";
export const SECONDARY_ORIGIN = "http://localhost:5500";
export const FORBIDDEN_ORIGIN = "https://evil.example";

/**
 * Fake secret values (AC-PX14): none of them may show up in a response
 * body, a log line or an error message. The messages may name the
 * *variable* (e.g. `Falta STEAM_API_KEY en el Worker.`) but never its
 * value.
 */
export const SECRETS = Object.freeze({
  STEAM_API_KEY: "steam-api-key-value",
  IGDB_CLIENT_ID: "igdb-client-id-value",
  IGDB_CLIENT_SECRET: "igdb-client-secret-value",
  DISCOGS_TOKEN: "discogs-token-value",
});

/** Twitch `access_token` returned by the fake token endpoint (SEC-PX06). */
export const TWITCH_ACCESS_TOKEN = "twitch-access-token-secret";

/** Default `env` double: all four secrets plus the allowed-origin list. */
export function makeEnv(overrides = {}) {
  return {
    ALLOWED_ORIGIN: ALLOWED_ORIGIN_LIST,
    STEAM_API_KEY: SECRETS.STEAM_API_KEY,
    IGDB_CLIENT_ID: SECRETS.IGDB_CLIENT_ID,
    IGDB_CLIENT_SECRET: SECRETS.IGDB_CLIENT_SECRET,
    DISCOGS_TOKEN: SECRETS.DISCOGS_TOKEN,
    ...overrides,
  };
}

/**
 * Imports a fresh Worker module instance. The `?v=N` query busts the
 * ESM cache so module-level state (the IGDB token cache) starts clean
 * for every test (AC-PX09).
 *
 * @returns {Promise<{ fetch: (request: Request, env: object, ctx?: object) => Promise<Response> }>}
 */
export async function loadWorker() {
  const moduleUrl = new URL(
    `../../cloudflare/proxy/src/index.js?v=${++workerLoadCount}`,
    import.meta.url
  );
  const module = await import(moduleUrl.href);
  return module.default;
}

/** Builds an absolute `Request` against the Worker origin. */
export function makeRequest(path, init = {}) {
  return new Request(`${WORKER_ORIGIN}${path}`, init);
}

/**
 * Dispatches one request through `worker.fetch` with the given `env`.
 * `ctx` is the Cloudflare context (unused by this Worker).
 */
export function callWorker(worker, env, path, init = {}) {
  return worker.fetch(makeRequest(path, init), env, {});
}

/**
 * Installs a fake `globalThis.fetch` that records every call as
 * `{ url, init, at }` (`at` comes from `Date.now()`, so a fake clock
 * makes the recorded timestamps controllable — AC-PX09) and returns
 * whatever `handler(url, entry)` returns (or throws).
 *
 * The returned array carries a `restore()` method; call it from
 * `t.after` so the pristine fetch never leaks into another test.
 *
 * @param {(url: string, entry: object) => unknown} handler
 */
export function installFetchMock(handler) {
  assert.equal(typeof handler, "function", "fetch handler is required");
  const calls = [];

  globalThis.fetch = async (url, init = {}) => {
    const entry = { url: String(url), init, at: Date.now() };
    calls.push(entry);
    return handler(entry.url, entry);
  };

  calls.restore = () => {
    globalThis.fetch = originalGlobalFetch;
  };

  return calls;
}

/**
 * Replaces `Date.now` with a controllable clock so token expiry can be
 * exercised without sleeping (AC-PX09: timestamps of the fake fetch
 * records, never real timers).
 *
 * @param {number} [startMs]
 */
export function installFakeClock(startMs = Date.now()) {
  const originalNow = Date.now;
  let current = startMs;

  Date.now = () => current;

  return {
    now: () => current,
    advance(ms) {
      current += ms;
    },
    restore() {
      Date.now = originalNow;
    },
  };
}

/**
 * Captures `console.error`/`console.log`/`console.warn` so a test can
 * prove no secret value is ever logged (SEC-PX04 / AC-PX14).
 */
export function captureConsole() {
  const lines = [];
  const original = {
    error: console.error,
    log: console.log,
    warn: console.warn,
  };

  const record =
    (level) =>
    (...args) => {
      lines.push(`${level}: ${args.map(String).join(" ")}`);
    };

  console.error = record("error");
  console.log = record("log");
  console.warn = record("warn");

  return {
    lines,
    restore() {
      console.error = original.error;
      console.log = original.log;
      console.warn = original.warn;
    },
  };
}

/** Fake Twitch token endpoint body (API-PX10). */
export function twitchTokenResponse({
  status = 200,
  accessToken = TWITCH_ACCESS_TOKEN,
  expiresIn = 3600,
} = {}) {
  const body =
    status === 200
      ? JSON.stringify({ access_token: accessToken, expires_in: expiresIn })
      : JSON.stringify({ message: "twitch error" });
  return new Response(body, {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

/** Steam `GetOwnedGames` payload factory (API-PX08). */
export function ownedGamesPayload(games) {
  return { response: games === undefined ? {} : { games } };
}

/** Steam game fixture: 90 minutes ⇒ 1.5 h, `rtime_last_played` epoch s. */
export function steamGame(overrides = {}) {
  return {
    appid: 10,
    name: "Juego de prueba",
    playtime_forever: 90,
    rtime_last_played: 1700000000,
    ...overrides,
  };
}

/**
 * Asserts a Worker error response: exact status, Spanish text, plain
 * text. Returns the body so callers can keep checking it (e.g. AC-PX14
 * secret hygiene) without reading the stream twice.
 */
export async function assertTextError(response, status, message) {
  assert.equal(response.status, status, `status for "${message}"`);
  assert.equal(
    response.headers.get("Content-Type"),
    "text/plain; charset=utf-8",
    "API-PX09 error content type"
  );
  const text = await response.text();
  assert.equal(text, message);
  return text;
}
