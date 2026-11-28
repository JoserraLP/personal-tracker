// =============================================================
// Shared helpers for the `js/games/gamesApiClient.js` test suite.
// No external dependencies: `node:test`, `mock.module` (requires
// `--experimental-test-module-mocks`) and a fake `globalThis.fetch`.
// =============================================================

import assert from "node:assert/strict";
import { mock } from "node:test";

export const TEST_API_KEY = "test-rawg-key";
export const TEST_STEAM_PROXY = "https://steam-proxy.test";
export const VALID_STEAM_ID = "76561198000000000";

let clientLoadCount = 0;

/**
 * Replaces `js/config.js` with a double and returns a freshly imported
 * games API client. The query string on the module URL busts the ESM
 * cache so each configuration gets its own client instance.
 *
 * `mock.restoreAll()` is required because Node does not allow mocking the
 * same module twice without restoring it first.
 *
 * @param {{ rawgApiKey?: string, steamProxyUrl?: string }} [config]
 */
export async function loadGamesClient({
  rawgApiKey = "",
  steamProxyUrl = "",
} = {}) {
  mock.restoreAll();
  mock.module(new URL("../../js/config.js", import.meta.url).href, {
    namedExports: {
      APP_VERSION: "00000000",
      firebaseConfig: {},
      TMDB_API_KEY: "",
      RAWG_API_KEY: rawgApiKey,
      GOOGLE_BOOKS_API_KEY: "",
      IGDB_PROXY_URL: "",
      STEAM_PROXY_URL: steamProxyUrl,
    },
  });

  const moduleUrl = new URL(
    `../../js/games/gamesApiClient.js?v=${++clientLoadCount}`,
    import.meta.url
  );
  return import(moduleUrl.href);
}

/**
 * Installs a fake `fetch` that records every call as `{ url, init }`.
 * `payload` may be a body, a full response (`{ ok, status, json }`) or a
 * function receiving `(url, entry)` that returns/throws.
 *
 * @param {unknown} [payload]
 * @returns {{ url: string, init: object }[]}
 */
export function installFetchMock(payload = { count: 0, page: 1, results: [] }) {
  const calls = [];

  globalThis.fetch = async (url, init = {}) => {
    const entry = { url: String(url), init };
    calls.push(entry);

    const body =
      typeof payload === "function" ? await payload(entry.url, entry) : payload;

    if (body && typeof body === "object" && "ok" in body && "status" in body) {
      return body; // Full response already built (e.g. 401/429/404).
    }

    return {
      ok: true,
      status: 200,
      json: async () => body,
    };
  };

  return calls;
}

/**
 * Installs a guard `fetch` for tests that must perform zero network calls.
 * Any request is recorded and then fails, so an unexpected call surfaces as
 * a test failure instead of silently hitting the real network. Mutation
 * methods (POST/PUT/PATCH/DELETE) are also tracked as writes to prove that
 * an operation left the library untouched.
 *
 * @returns {{
 *   calls: { url: string, init: object }[],
 *   writes: { url: string, init: object }[],
 *   restore: () => void,
 * }}
 */
export function installFetchCounter() {
  const calls = [];
  const writes = [];
  const original = globalThis.fetch;

  globalThis.fetch = async (url, init = {}) => {
    const entry = { url: String(url), init };
    const method = String(init.method ?? "GET").toUpperCase();
    calls.push(entry);
    if (method !== "GET" && method !== "HEAD") writes.push(entry);
    throw new Error(`No network allowed in tests: ${entry.url}`);
  };

  return {
    calls,
    writes,
    restore() {
      globalThis.fetch = original;
    },
  };
}

/** Non-OK HTTP response (401, 404, 429, …). */
export function httpError(status) {
  return { ok: false, status, json: async () => ({ detail: "error" }) };
}

/** RAWG paged list body. */
export function pagedResults(results, { page = 1, count = results.length } = {}) {
  return { count, page, results };
}

/** RAWG game summary fixture (RawgGameSummary contract). */
export function summaryFixture(overrides = {}) {
  return {
    id: 3328,
    name: "Hades",
    slug: "hades",
    background_image: "https://media.rawg.io/media/games/hades.jpg",
    released: "2020-09-17",
    platforms: [
      { platform: { name: "PC" } },
      { platform: { name: "Nintendo Switch" } },
    ],
    genres: [{ name: "Action" }, { name: "RPG" }],
    metacritic: 87,
    rating: 4.5,
    ratings_count: 12345,
    ...overrides,
  };
}

/** RAWG game detail fixture (RawgGameDetail contract). */
export function detailFixture(overrides = {}) {
  return {
    ...summaryFixture(),
    background_image_additional:
      "https://media.rawg.io/media/games/hades-bg.jpg",
    description_raw: "A rogue-like dungeon crawler.",
    developers: [{ name: "Supergiant Games" }],
    publishers: [{ name: "Supergiant Games" }],
    tags: [{ name: "Roguelike" }, { name: "Action" }],
    playtime: 12,
    stores: [{ url: "https://store.steampowered.com/app/1145360/" }],
    ...overrides,
  };
}

/** Asserts a promise rejects with a `GamesApiError` and the given code. */
export async function assertGamesRejection(promise, code, messageIncludes) {
  await assert.rejects(promise, (error) => {
    assert.equal(error.name, "GamesApiError", `name: ${error.name}`);
    assert.equal(error.code, code, `code: ${error.code}`);
    if (messageIncludes) {
      assert.ok(
        String(error.message).includes(messageIncludes),
        `message "${error.message}" does not include "${messageIncludes}"`
      );
    }
    return true;
  });
}
