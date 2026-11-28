// =============================================================
// Shared helpers for the `js/books/booksApiClient.js` test suite.
// No external dependencies: `node:test`, `mock.module` (requires
// `--experimental-test-module-mocks`) and a fake `globalThis.fetch`.
// =============================================================

import assert from "node:assert/strict";
import { mock } from "node:test";

export const TEST_GOOGLE_BOOKS_KEY = "test-google-books-key";
export const NO_KEY_MESSAGE =
  "Google Books no está configurado: se usa solo Open Library.";

/** Exact `fields` list shared by API-B01 and API-B02. */
export const OPEN_LIBRARY_FIELDS = [
  "key",
  "title",
  "subtitle",
  "author_name",
  "first_publish_year",
  "publisher",
  "number_of_pages_median",
  "isbn",
  "cover_i",
  "subject",
  "series",
  "edition_key",
  "ratings_average",
  "ratings_count",
].join(",");

let clientLoadCount = 0;

/**
 * Replaces `js/config.js` with a double and returns a freshly imported
 * books API client. The query string on the module URL busts the ESM
 * cache so each configuration gets its own client instance (and its own
 * session cache).
 *
 * `mock.restoreAll()` is required because Node does not allow mocking the
 * same module twice without restoring it first.
 *
 * @param {{ googleBooksApiKey?: string }} [config]
 */
export async function loadBooksClient({ googleBooksApiKey = "" } = {}) {
  mock.restoreAll();
  mock.module(new URL("../../js/config.js", import.meta.url).href, {
    namedExports: {
      APP_VERSION: "00000000",
      firebaseConfig: {},
      TMDB_API_KEY: "",
      RAWG_API_KEY: "",
      GOOGLE_BOOKS_API_KEY: googleBooksApiKey,
      IGDB_PROXY_URL: "",
      STEAM_PROXY_URL: "",
    },
  });

  const moduleUrl = new URL(
    `../../js/books/booksApiClient.js?v=${++clientLoadCount}`,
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
export function installFetchMock(payload = openLibrarySearchBody([])) {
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

/** Non-OK HTTP response (401, 404, 429, …). */
export function httpError(status) {
  return { ok: false, status, json: async () => ({ error: "error" }) };
}

/** Open Library `/search.json` body (API-B01/API-B02). */
export function openLibrarySearchBody(docs, { numFound = docs.length } = {}) {
  return { numFound, docs };
}

/** Open Library search document fixture. */
export function openLibraryDoc(overrides = {}) {
  return {
    key: "/works/OL27448W",
    title: "Dune",
    subtitle: null,
    author_name: ["Frank Herbert"],
    first_publish_year: 1965,
    publisher: ["Chilton"],
    number_of_pages_median: 412,
    isbn: ["9780441172719", "0441172717"],
    cover_i: 8231856,
    subject: ["Science fiction", "Adventure"],
    series: ["Dune Chronicles"],
    edition_key: ["OL123M"],
    ratings_average: 4.2,
    ratings_count: 1000,
    ...overrides,
  };
}

/** Google Books `/volumes` body (API-B05). */
export function googleBooksBody(items, { totalItems = items.length } = {}) {
  return { totalItems, items };
}

/** Google Books volume fixture (GoogleBooksVolume contract). */
export function googleBooksVolume(overrides = {}) {
  const volumeInfo = {
    title: "Dune",
    subtitle: null,
    authors: ["Frank Herbert"],
    publisher: "Chilton",
    publishedDate: "1965-08-01",
    pageCount: 528,
    industryIdentifiers: [
      { type: "ISBN_13", identifier: "9780441172719" },
      { type: "ISBN_10", identifier: "0441172717" },
    ],
    categories: ["Fiction / Science Fiction"],
    language: "en",
    imageLinks: {
      thumbnail:
        "http://books.google.com/books/content?id=gb-dune-1&printsec=frontcover",
    },
    description: "A desert planet and its spice.",
    averageRating: 4.6,
    ratingsCount: 3412,
    ...(overrides.volumeInfo ?? {}),
  };

  return {
    id: overrides.id ?? "gb-dune-1",
    volumeInfo,
  };
}

/** `true` when the URL points at Google Books (AC-B01/AC-B42). */
export function isGoogleBooksUrl(url) {
  const parsed = new URL(String(url));
  return (
    parsed.hostname === "www.googleapis.com" &&
    parsed.pathname.startsWith("/books/v1")
  );
}

/**
 * Asserts an Open Library search URL carries the expected `q`, `limit=20`
 * and the exact API-B01/API-B02 `fields` list.
 *
 * @param {string} rawUrl
 * @param {{ q: string, sort?: string | null }} expected
 */
export function assertOpenLibrarySearchUrl(rawUrl, { q, sort = null }) {
  const url = new URL(rawUrl);

  assert.equal(url.origin, "https://openlibrary.org");
  assert.equal(url.pathname, "/search.json");
  assert.equal(url.searchParams.get("q"), q);
  assert.equal(url.searchParams.get("limit"), "20");

  const fields = url.searchParams.get("fields");
  assert.equal(fields, OPEN_LIBRARY_FIELDS);

  assert.equal(url.searchParams.get("sort"), sort);
  return url;
}

/** Asserts a promise rejects with a `BooksApiError` and the given code. */
export async function assertBooksRejection(promise, code, messageIncludes) {
  await assert.rejects(promise, (error) => {
    assert.equal(error.name, "BooksApiError", `name: ${error.name}`);
    assert.equal(error.code, code, `code: ${error.code}`);
    assert.ok(error instanceof Error, "BooksApiError extends Error");
    if (messageIncludes) {
      assert.ok(
        String(error.message).includes(messageIncludes),
        `message "${error.message}" does not include "${messageIncludes}"`
      );
    }
    return true;
  });
}
