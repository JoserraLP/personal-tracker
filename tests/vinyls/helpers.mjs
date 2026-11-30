// =============================================================
// Shared helpers for the `js/vinyls/vinylsApiClient.js` test suite.
// No external dependencies: `node:test`, `mock.module` (requires
// `--experimental-test-module-mocks`) and a fake `globalThis.fetch`.
// =============================================================

import assert from "node:assert/strict";
import { mock } from "node:test";

export const TEST_DISCOGS_TOKEN = "test-discogs-token";
export const NO_TOKEN_MESSAGE =
  "Discogs no está configurado: se usa MusicBrainz.";

/** 900 KB guard from API-V07 / AC-V42. */
export const MAX_COVER_BYTES = 900 * 1024;

let clientLoadCount = 0;

/** Pristine `fetch` captured once so `restore()` never chains mocks. */
const originalGlobalFetch = globalThis.fetch;

/**
 * Replaces `js/config.js` with a double and returns a freshly imported
 * vinyls API client. The query string on the module URL busts the ESM
 * cache so each configuration gets its own client instance (and its own
 * session cache and MusicBrainz queue).
 *
 * `mock.restoreAll()` is required because Node does not allow mocking the
 * same module twice without restoring it first.
 *
 * @param {{ discogsToken?: string }} [config]
 */
export async function loadVinylsClient({ discogsToken = "" } = {}) {
  mock.restoreAll();
  mock.module(new URL("../../js/config.js", import.meta.url).href, {
    namedExports: {
      APP_VERSION: "00000000",
      firebaseConfig: {},
      TMDB_API_KEY: "",
      RAWG_API_KEY: "",
      GOOGLE_BOOKS_API_KEY: "",
      DISCOGS_TOKEN: discogsToken,
      IGDB_PROXY_URL: "",
      STEAM_PROXY_URL: "",
    },
  });

  const moduleUrl = new URL(
    `../../js/vinyls/vinylsApiClient.js?v=${++clientLoadCount}`,
    import.meta.url
  );
  return import(moduleUrl.href);
}

/**
 * Installs a fake `fetch` that records every call as
 * `{ url, init, startedAt }`. `startedAt` is captured when `fetch` is
 * invoked so the MusicBrainz queue spacing can be measured (AC-V07).
 * `payload` may be a body, a full response (`{ ok, status, json }`) or a
 * function receiving `(url, entry)` that returns/throws.
 *
 * The returned array carries a `restore()` method so a suite can put the
 * original `globalThis.fetch` back and avoid leaking the mock (NFR-V07).
 *
 * @param {unknown} [payload]
 * @returns {{ url: string, init: object, startedAt: number }[] & { restore: () => void }}
 */
export function installFetchMock(payload = musicBrainzSearchBody([])) {
  const calls = [];

  globalThis.fetch = async (url, init = {}) => {
    const entry = { url: String(url), init, startedAt: Date.now() };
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

  calls.restore = () => {
    globalThis.fetch = originalGlobalFetch;
  };

  return calls;
}

/** Non-OK HTTP response (401, 404, 429, …). */
export function httpError(status) {
  return { ok: false, status, json: async () => ({ error: "error" }) };
}

/** Discogs `/database/search` body (API-V01). */
export function discogsSearchBody(results) {
  return { results };
}

/** Discogs search result fixture (VinylCatalogItem source "discogs"). */
export function discogsSearchResult(overrides = {}) {
  return {
    id: 7018,
    title: "Pink Floyd - Wish You Were Here",
    year: 1975,
    label: ["Harvest"],
    catno: "PCS 7018",
    format: ["Vinyl", "LP", "Album"],
    country: "GB",
    genre: ["Rock"],
    style: ["Prog Rock"],
    cover_image: "https://img.discogs.com/wish-you-were-here.jpg",
    barcode: ["0190295944527"],
    ...overrides,
  };
}

/** MusicBrainz `/release` search body (API-V03). */
export function musicBrainzSearchBody(releases) {
  return { releases };
}

/** MusicBrainz search result fixture (VinylCatalogItem source "musicbrainz"). */
export function musicBrainzRelease(overrides = {}) {
  return {
    id: "mbid-wish-you-were-here",
    title: "Wish You Were Here",
    date: "1975-09-12",
    country: "GB",
    barcode: "0190295944527",
    "artist-credit": [{ name: "Pink Floyd" }],
    "label-info": [{ label: { name: "Harvest" }, catno: "PCS 7018" }],
    media: [{ format: '12" Vinyl' }],
    ...overrides,
  };
}

/** MusicBrainz release detail fixture (API-V04). */
export function musicBrainzReleaseDetail(overrides = {}) {
  return {
    ...musicBrainzRelease(),
    media: [
      {
        format: '12" Vinyl',
        tracks: [
          {
            position: "A1",
            title: "Shine On You Crazy Diamond",
            length: 810000,
            recording: { title: "Shine On You Crazy Diamond" },
          },
        ],
      },
    ],
    ...overrides,
  };
}

/** Discogs release detail fixture (API-V02). */
export function discogsReleaseDetail(overrides = {}) {
  return {
    id: 7018,
    title: "Wish You Were Here",
    year: 1975,
    country: "GB",
    artists: [{ name: "Pink Floyd" }],
    labels: [{ name: "Harvest", catno: "PCS 7018" }],
    formats: [
      {
        name: "Vinyl",
        descriptions: ["LP", "Album", '12"', "33 ⅓ RPM"],
      },
    ],
    genres: ["Rock"],
    styles: ["Prog Rock"],
    images: [{ uri: "https://img.discogs.com/wish-you-were-here.jpg" }],
    identifiers: [{ type: "Barcode", value: "0190295944527" }],
    tracklist: [
      { position: "A1", title: "Shine On You Crazy Diamond", duration: "13:30" },
    ],
    ...overrides,
  };
}

/** `true` when the URL points at api.discogs.com. */
export function isDiscogsUrl(url) {
  return new URL(String(url)).hostname === "api.discogs.com";
}

/** `true` when the URL points at musicbrainz.org. */
export function isMusicBrainzUrl(url) {
  return new URL(String(url)).hostname === "musicbrainz.org";
}

/**
 * Asserts a Discogs search URL carries `type=release`, `per_page=20`,
 * `page=1` and the routed field/value (AC-V02, AC-V03).
 *
 * @param {string} rawUrl
 * @param {{ field: "barcode"|"catno"|"q", value: string }} expected
 */
export function assertDiscogsSearchUrl(rawUrl, { field, value }) {
  const url = new URL(rawUrl);

  assert.equal(url.origin, "https://api.discogs.com");
  assert.equal(url.pathname, "/database/search");
  assert.equal(url.searchParams.get("type"), "release");
  assert.equal(url.searchParams.get("per_page"), "20");
  assert.equal(url.searchParams.get("page"), "1");
  assert.equal(url.searchParams.get(field), value);
  return url;
}

/**
 * Asserts a MusicBrainz search URL carries `fmt=json` and `limit=20`
 * (AC-V02). Returns the parsed URL so callers can check `query`.
 *
 * @param {string} rawUrl
 */
export function assertMusicBrainzSearchUrl(rawUrl) {
  const url = new URL(rawUrl);

  assert.equal(url.origin, "https://musicbrainz.org");
  assert.equal(url.pathname, "/ws/2/release");
  assert.equal(url.searchParams.get("fmt"), "json");
  assert.equal(url.searchParams.get("limit"), "20");
  return url;
}

/** Asserts a promise rejects with a `VinylsApiError` and the given code. */
export async function assertVinylsRejection(promise, code, messageIncludes) {
  await assert.rejects(promise, (error) => {
    assert.equal(error.name, "VinylsApiError", `name: ${error.name}`);
    assert.equal(error.code, code, `code: ${error.code}`);
    assert.ok(error instanceof Error, "VinylsApiError extends Error");
    if (messageIncludes) {
      assert.ok(
        String(error.message).includes(messageIncludes),
        `message "${error.message}" does not include "${messageIncludes}"`
      );
    }
    return true;
  });
}

/**
 * Builds a base64 JPEG data URL whose payload decodes to roughly `bytes`
 * bytes. Used to exercise the ≤900 KB guard without real image decoding
 * (AC-V42).
 *
 * @param {number} bytes
 */
export function jpegDataUrlOfBytes(bytes) {
  const payloadLength = Math.ceil(bytes / 3) * 4;
  return `data:image/jpeg;base64,${"A".repeat(payloadLength)}`;
}

/**
 * Installs the minimum browser globals `attachCoverDataUrl` needs:
 * `createImageBitmap` returns a fake 1200×800 image and
 * `document.createElement("canvas")` serializes to `dataUrl`.
 *
 * Returns `{ restore }`; call it from `t.after` so globals never leak.
 *
 * @param {{ dataUrl: string }} options
 */
export function installCanvasMock({ dataUrl }) {
  const originalCreateImageBitmap = globalThis.createImageBitmap;
  const originalDocument = globalThis.document;

  globalThis.createImageBitmap = async () => ({
    width: 1200,
    height: 800,
    close() {},
  });

  const context = {
    imageSmoothingEnabled: true,
    drawImage() {},
  };
  const canvas = {
    width: 0,
    height: 0,
    getContext: () => context,
    toDataURL: () => dataUrl,
  };

  globalThis.document = {
    createElement: () => canvas,
  };

  return {
    canvas,
    restore() {
      globalThis.createImageBitmap = originalCreateImageBitmap;
      globalThis.document = originalDocument;
    },
  };
}
