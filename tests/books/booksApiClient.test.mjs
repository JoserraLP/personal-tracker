// =============================================================
// Books API client suite (REQ-B16, NFR-B07).
// Covers AC-B01, AC-B02, AC-B03, AC-B06, AC-B07 and AC-B42:
// Open Library works without a Google Books key (zero requests to
// googleapis.com and a NO_API_KEY notice), search/subject URLs with
// the exact `fields` list and `limit=20`, BooksApiError mapping for
// network/401/429/404/PARSE, ISBN normalization with dashes and
// optional Google Books enrichment whose failures are swallowed.
// =============================================================

import assert from "node:assert/strict";
import test from "node:test";

import {
  assertBooksRejection,
  assertOpenLibrarySearchUrl,
  googleBooksBody,
  googleBooksVolume,
  httpError,
  installFetchMock,
  isGoogleBooksUrl,
  loadBooksClient,
  NO_KEY_MESSAGE,
  openLibraryDoc,
  openLibrarySearchBody,
  TEST_GOOGLE_BOOKS_KEY,
} from "./helpers.mjs";

const NETWORK_MESSAGE = "No se pudo conectar con el servicio.";
const RATE_LIMIT_MESSAGE = "Se ha superado el límite de peticiones (429).";
const NOT_FOUND_MESSAGE = "Recurso no encontrado (404).";
const ISBN_NOT_FOUND_MESSAGE =
  "No encontramos ningún libro con ese ISBN. Puedes añadirlo manualmente.";

// -------------------------------------------------------------
// AC-B01 — empty key: Open Library only, zero googleapis requests
// -------------------------------------------------------------

test("AC-B01 · empty key searches Open Library with zero googleapis requests and a NO_API_KEY notice", async () => {
  const client = await loadBooksClient({ googleBooksApiKey: "" });
  const calls = installFetchMock(openLibrarySearchBody([openLibraryDoc()]));

  assert.equal(client.isOpenLibraryConfigured(), true);
  assert.equal(client.isGoogleBooksConfigured(), false);

  const result = await client.searchBooks("Dune");

  assert.equal(result.length, 1);
  assert.equal(result[0].title, "Dune");
  assert.equal(calls.length, 1, "Open Library needs exactly one request");
  assert.equal(isGoogleBooksUrl(calls[0].url), false);
  assert.equal(
    calls.filter((call) => isGoogleBooksUrl(call.url)).length,
    0,
    "no request may reach googleapis.com without a key"
  );

  // Google Books throws NO_API_KEY before touching the network.
  await assertBooksRejection(
    client.fetchGoogleBooksVolume("gb-dune-1"),
    "NO_API_KEY",
    NO_KEY_MESSAGE
  );
  assert.equal(calls.length, 1, "NO_API_KEY must not emit any request");
});

test("AC-B01 · a whitespace-only key counts as not configured and stays offline", async () => {
  const client = await loadBooksClient({ googleBooksApiKey: "   " });
  const calls = installFetchMock(openLibrarySearchBody([openLibraryDoc()]));

  assert.equal(client.isGoogleBooksConfigured(), false);

  const result = await client.browseBooksBySubject("Science fiction");

  assert.equal(result.length, 1);
  assert.equal(calls.length, 1);
  assert.equal(calls.filter((call) => isGoogleBooksUrl(call.url)).length, 0);
});

// -------------------------------------------------------------
// AC-B02 — search URL: fields and limit=20
// -------------------------------------------------------------

test("AC-B02 · searching «1984» builds the Open Library URL with the exact fields and limit=20", async () => {
  const client = await loadBooksClient({ googleBooksApiKey: "" });
  const calls = installFetchMock(
    openLibrarySearchBody([
      openLibraryDoc({
        title: "1984",
        author_name: ["George Orwell"],
        first_publish_year: 1949,
        isbn: ["9780451524935"],
        subject: ["Dystopia"],
      }),
    ])
  );

  const result = await client.searchBooks("1984");

  assert.equal(calls.length, 1);
  assert.equal(calls[0].init.method, "GET");
  assertOpenLibrarySearchUrl(calls[0].url, { q: "1984" });

  assert.equal(result.length, 1);
  assert.equal(result[0].title, "1984");
  assert.deepEqual(result[0].authors, ["George Orwell"]);
  assert.equal(result[0].publishYear, 1949);
  assert.equal(
    result[0].coverUrl,
    "https://covers.openlibrary.org/b/id/8231856-L.jpg?default=false"
  );

  // Fewer than 2 characters never reach the network (API-B01 boundary).
  assert.deepEqual(await client.searchBooks("1"), []);
  assert.equal(calls.length, 1, "short queries must not emit a request");
});

// -------------------------------------------------------------
// AC-B03 — subject browsing with the `subject:` prefix
// -------------------------------------------------------------

test("AC-B03 · browsing a subject uses q=subject:\"…\", sort=editions, limit=20 and the same fields", async () => {
  const client = await loadBooksClient({ googleBooksApiKey: "" });
  const calls = installFetchMock(openLibrarySearchBody([openLibraryDoc()]));

  const result = await client.browseBooksBySubject("Ciencia ficción");

  assert.equal(result.length, 1);
  assert.equal(calls.length, 1);
  assertOpenLibrarySearchUrl(calls[0].url, {
    q: 'subject:"Ciencia ficción"',
    sort: "editions",
  });

  const url = new URL(calls[0].url);
  assert.equal(url.searchParams.get("sort"), "editions");

  assert.deepEqual(await client.browseBooksBySubject("   "), []);
  assert.equal(calls.length, 1, "an empty subject must not emit a request");
});

// -------------------------------------------------------------
// AC-B06 — network/401/429/404/PARSE map to BooksApiError
// -------------------------------------------------------------

test("AC-B06 · network failure, 401 and 429 map to NETWORK/HTTP_429 and the client stays usable", async () => {
  const client = await loadBooksClient({ googleBooksApiKey: "" });

  const plainNetworkCalls = installFetchMock(() => {
    throw new TypeError("fetch failed");
  });
  await assertBooksRejection(client.searchBooks("Dune"), "NETWORK", NETWORK_MESSAGE);
  assert.equal(
    plainNetworkCalls.length,
    1,
    "a NETWORK error without a reset cause must not be retried"
  );

  installFetchMock(httpError(429));
  await assertBooksRejection(
    client.searchBooks("1984"),
    "HTTP_429",
    RATE_LIMIT_MESSAGE
  );

  // The contract has no HTTP_401: unauthorized is a connection failure.
  installFetchMock(httpError(401));
  await assertBooksRejection(
    client.searchBooks("Dune Messiah"),
    "NETWORK",
    NETWORK_MESSAGE
  );

  const calls = installFetchMock(openLibrarySearchBody([openLibraryDoc()]));
  const result = await client.searchBooks("Dune");

  assert.equal(calls.length, 1);
  assert.equal(result.length, 1, "the client remains operational after errors");
});

test("AC-B06 · work detail 404 maps to HTTP_404 and edition 404 resolves to null", async () => {
  const client = await loadBooksClient({ googleBooksApiKey: "" });

  const calls = installFetchMock(httpError(404));

  await assertBooksRejection(
    client.fetchOpenLibraryWorkDetail("/works/OL27448W"),
    "HTTP_404",
    NOT_FOUND_MESSAGE
  );

  const edition = await client.fetchOpenLibraryEdition("OL123M");
  assert.equal(edition, null, "a missing edition keeps the partial payload");
  assert.equal(calls.length, 2);

  assert.equal(
    new URL(calls[0].url).href,
    "https://openlibrary.org/works/OL27448W.json"
  );
  assert.equal(
    new URL(calls[1].url).href,
    "https://openlibrary.org/books/OL123M.json"
  );
});

test("AC-B06 · malformed Open Library JSON maps to PARSE", async () => {
  const client = await loadBooksClient({ googleBooksApiKey: "" });

  const calls = installFetchMock({
    ok: true,
    status: 200,
    json: async () => {
      throw new SyntaxError("Unexpected token <");
    },
  });

  await assertBooksRejection(
    client.searchBooks("Dune"),
    "PARSE",
    "Respuesta no válida del servicio."
  );
  assert.equal(calls.length, 1, "PARSE must not be retried");
});

// -------------------------------------------------------------
// AC-B07 — ISBN with dashes is normalized before searching
// -------------------------------------------------------------

test("AC-B07 · «978-0-451-52493-5» is searched as isbn:9780451524935", async () => {
  const client = await loadBooksClient({ googleBooksApiKey: "" });
  const calls = installFetchMock(
    openLibrarySearchBody([
      openLibraryDoc({
        title: "1984",
        author_name: ["George Orwell"],
        isbn: ["9780451524935"],
      }),
    ])
  );

  const result = await client.searchBooks("978-0-451-52493-5");

  assert.equal(calls.length, 1);
  assertOpenLibrarySearchUrl(calls[0].url, { q: "isbn:9780451524935" });
  assert.equal(result[0].isbn13, "9780451524935");

  // lookupIsbn applies the same normalization and reports zero results.
  const emptyCalls = installFetchMock(openLibrarySearchBody([]));
  await assertBooksRejection(
    client.lookupIsbn("0-306-40615-2"),
    "ISBN_NOT_FOUND",
    ISBN_NOT_FOUND_MESSAGE
  );
  assert.equal(emptyCalls.length, 1);
  assertOpenLibrarySearchUrl(emptyCalls[0].url, { q: "isbn:0306406152" });

  // An invalid ISBN is rejected without any request.
  await assertBooksRejection(
    client.lookupIsbn("123"),
    "ISBN_NOT_FOUND",
    ISBN_NOT_FOUND_MESSAGE
  );
  assert.equal(emptyCalls.length, 1, "invalid ISBNs must not emit a request");
});

// -------------------------------------------------------------
// AC-B42 — configured Google Books adds enrichment
// -------------------------------------------------------------

test("AC-B42 · a configured key enriches a result lacking ratings with Google Books data", async () => {
  const client = await loadBooksClient({
    googleBooksApiKey: TEST_GOOGLE_BOOKS_KEY,
  });
  const calls = installFetchMock((url) =>
    isGoogleBooksUrl(url)
      ? googleBooksBody([googleBooksVolume()])
      : openLibrarySearchBody([
          openLibraryDoc({ ratings_average: null, ratings_count: null }),
        ])
  );

  assert.equal(client.isGoogleBooksConfigured(), true);

  const result = await client.searchBooks("Dune");

  assert.equal(calls.length, 2, "Open Library plus one Google Books call");
  assert.equal(isGoogleBooksUrl(calls[0].url), false);
  assert.equal(isGoogleBooksUrl(calls[1].url), true);

  const googleUrl = new URL(calls[1].url);
  assert.equal(
    googleUrl.origin + googleUrl.pathname,
    "https://www.googleapis.com/books/v1/volumes"
  );
  assert.equal(googleUrl.searchParams.get("q"), "Dune");
  assert.equal(googleUrl.searchParams.get("maxResults"), "20");
  assert.equal(googleUrl.searchParams.get("country"), "US");
  assert.equal(googleUrl.searchParams.get("key"), TEST_GOOGLE_BOOKS_KEY);

  // Open Library wins and Google only fills the empty ratings gaps.
  assert.equal(result.length, 1);
  assert.equal(result[0].source, "openlibrary");
  assert.equal(result[0].googleBooksId, null);
  assert.equal(result[0].externalRating, 4.6);
  assert.equal(result[0].ratingsCount, 3412);
  assert.equal(result[0].totalPages, 412, "Open Library metadata is preserved");
});

// -------------------------------------------------------------
// AC-B06 — Google Books failures are swallowed silently
// -------------------------------------------------------------

test("AC-B06 · Google Books 429 and network failures never break Open Library results", async () => {
  for (const failure of ["http-429", "network"]) {
    const client = await loadBooksClient({
      googleBooksApiKey: TEST_GOOGLE_BOOKS_KEY,
    });
    const calls = installFetchMock((url) => {
      if (!isGoogleBooksUrl(url)) {
        return openLibrarySearchBody([openLibraryDoc()]);
      }
      if (failure === "http-429") return httpError(429);
      throw new TypeError("fetch failed");
    });

    const result = await client.searchBooks("Dune");

    assert.equal(result.length, 1, `${failure}: Open Library list survives`);
    assert.equal(result[0].title, "Dune");
    assert.equal(result[0].source, "openlibrary");
    assert.equal(
      calls.filter((call) => isGoogleBooksUrl(call.url)).length,
      1,
      `${failure}: Google Books was attempted but silently skipped`
    );
  }
});

// -------------------------------------------------------------
// NFR-B04 — retries only for connection resets
// -------------------------------------------------------------

/** Mirrors the `fetch failed`/ECONNRESET shape seen in Node. */
function connectionResetError() {
  return new TypeError("fetch failed", {
    cause: Object.assign(new Error("read ECONNRESET"), {
      code: "ECONNRESET",
    }),
  });
}

/** Reset shapes a browser/Node transport may surface (NFR-B04). */
const RESET_VARIANTS = [
  {
    name: "cause code ECONNRESET",
    // Neutral message: only `code` identifies the reset here.
    make: () =>
      new TypeError("fetch failed", {
        cause: Object.assign(new Error("socket hang up"), {
          code: "ECONNRESET",
        }),
      }),
  },
  {
    name: "cause code ERR_CONNECTION_RESET",
    make: () =>
      new TypeError("fetch failed", {
        cause: Object.assign(new Error("socket hang up"), {
          code: "ERR_CONNECTION_RESET",
        }),
      }),
  },
  {
    name: "message-only connection reset",
    make: () =>
      new TypeError("fetch failed", {
        cause: new Error("read: connection reset by peer"),
      }),
  },
];

test("NFR-B04 · a catalog GET retries once after a connection reset and caches the success", async () => {
  const client = await loadBooksClient({ googleBooksApiKey: "" });
  let attempts = 0;
  const calls = installFetchMock(() => {
    attempts += 1;
    if (attempts === 1) throw connectionResetError();
    return openLibrarySearchBody([openLibraryDoc()]);
  });

  const result = await client.searchBooks("Dune");

  assert.equal(calls.length, 2, "one reset plus one successful retry");
  assert.equal(result.length, 1);
  assert.equal(result[0].title, "Dune");
  assert.notEqual(
    calls[0].init.signal,
    calls[1].init.signal,
    "each attempt gets a fresh AbortController signal"
  );

  // The successful retry populates the session cache (ALG-B07 unchanged).
  const repeated = await client.searchBooks("Dune");
  assert.equal(calls.length, 2, "the cached search emits no extra request");
  assert.equal(repeated.length, 1);
});

for (const variant of RESET_VARIANTS) {
  test(`NFR-B04 · a connection reset surfaces as NETWORK (${variant.name})`, async () => {
    const client = await loadBooksClient({ googleBooksApiKey: "" });
    let attempts = 0;
    const calls = installFetchMock(() => {
      attempts += 1;
      if (attempts === 1) throw variant.make();
      return openLibrarySearchBody([openLibraryDoc({ title: "Retried" })]);
    });

    const result = await client.searchBooks("Dune");

    assert.equal(calls.length, 2, `${variant.name}: one retry`);
    assert.equal(result[0].title, "Retried");
  });
}

test("NFR-B04 · two resets are retried before succeeding on the third attempt", async () => {
  const client = await loadBooksClient({ googleBooksApiKey: "" });
  let attempts = 0;
  const calls = installFetchMock(() => {
    attempts += 1;
    if (attempts <= 2) throw connectionResetError();
    return openLibrarySearchBody([openLibraryDoc({ title: "Dune Messiah" })]);
  });

  const result = await client.searchBooks("Dune Messiah");

  assert.equal(calls.length, 3, "two extra attempts at most");
  assert.equal(result[0].title, "Dune Messiah");
});

test("NFR-B04 · best-effort Google enrichment resets are not retried", async () => {
  const client = await loadBooksClient({
    googleBooksApiKey: TEST_GOOGLE_BOOKS_KEY,
  });
  const calls = installFetchMock((url) => {
    if (!isGoogleBooksUrl(url)) {
      return openLibrarySearchBody([openLibraryDoc()]);
    }
    throw connectionResetError();
  });

  const result = await client.searchBooks("Dune");

  assert.equal(result.length, 1, "Open Library results survive");
  assert.equal(result[0].title, "Dune");
  assert.equal(
    calls.filter((call) => isGoogleBooksUrl(call.url)).length,
    1,
    "enrichment must not pay the retry backoff"
  );
});

test("NFR-B04 · a reset while reading the body is NETWORK and retried", async () => {
  const client = await loadBooksClient({ googleBooksApiKey: "" });
  let attempts = 0;
  const calls = installFetchMock(() => {
    attempts += 1;
    if (attempts === 1) {
      return {
        ok: true,
        status: 200,
        json: async () => {
          throw connectionResetError();
        },
      };
    }
    return openLibrarySearchBody([openLibraryDoc()]);
  });

  const result = await client.searchBooks("Dune");

  assert.equal(calls.length, 2, "a body reset is retried, not PARSE");
  assert.equal(result[0].title, "Dune");
});

test("NFR-B04 · a persistent connection reset stops after two retries with NETWORK", async () => {
  const client = await loadBooksClient({ googleBooksApiKey: "" });
  const timestamps = [];
  const calls = installFetchMock(() => {
    timestamps.push(Date.now());
    throw connectionResetError();
  });

  await assertBooksRejection(
    client.browseBooksBySubject("Science fiction"),
    "NETWORK",
    NETWORK_MESSAGE
  );
  assert.equal(calls.length, 3, "initial attempt plus exactly two retries");

  const firstGap = timestamps[1] - timestamps[0];
  const secondGap = timestamps[2] - timestamps[1];
  assert.ok(
    firstGap >= 350 && firstGap < 750,
    `first backoff is ~400 ms (got ${firstGap} ms)`
  );
  assert.ok(
    secondGap >= 750 && secondGap < 1400,
    `second backoff is ~800 ms (got ${secondGap} ms)`
  );

  assert.notEqual(calls[0].init.signal, calls[1].init.signal);
  assert.notEqual(calls[1].init.signal, calls[2].init.signal);
});

test("NFR-B04 · a 10 s abort maps to NETWORK with exactly one attempt", async (t) => {
  const client = await loadBooksClient({ googleBooksApiKey: "" });
  const calls = [];

  globalThis.fetch = (url, init = {}) => {
    calls.push({ url: String(url), init });
    return new Promise((_resolve, reject) => {
      init.signal.addEventListener("abort", () => {
        const abortError = new Error("This operation was aborted");
        abortError.name = "AbortError";
        reject(abortError);
      });
    });
  };

  t.mock.timers.enable({ apis: ["setTimeout"] });

  const pending = client.searchBooks("Dune");
  const assertion = assert.rejects(pending, (error) => {
    assert.equal(error.name, "BooksApiError");
    assert.equal(error.code, "NETWORK");
    assert.equal(error.message, NETWORK_MESSAGE);
    return true;
  });

  t.mock.timers.tick(10_000);
  await assertion;
  t.mock.timers.reset();

  assert.equal(calls.length, 1, "a timeout must not be retried");
});

test("NFR-B04 · HTTP 404 and 429 responses are never retried", async () => {
  const client = await loadBooksClient({ googleBooksApiKey: "" });

  const notFoundCalls = installFetchMock(httpError(404));
  await assertBooksRejection(
    client.fetchOpenLibraryWorkDetail("/works/OL27448W"),
    "HTTP_404",
    NOT_FOUND_MESSAGE
  );
  assert.equal(notFoundCalls.length, 1, "404 must not be retried");

  const searchNotFoundCalls = installFetchMock(httpError(404));
  await assertBooksRejection(
    client.searchBooks("Dune"),
    "NETWORK",
    NETWORK_MESSAGE
  );
  assert.equal(
    searchNotFoundCalls.length,
    1,
    "a 404 mapped to NETWORK is still an HTTP error, not a reset"
  );

  const rateLimitCalls = installFetchMock(httpError(429));
  await assertBooksRejection(
    client.searchBooks("1984"),
    "HTTP_429",
    RATE_LIMIT_MESSAGE
  );
  assert.equal(rateLimitCalls.length, 1, "429 must not be retried");

  const invalidIsbnCalls = installFetchMock(openLibrarySearchBody([]));
  await assertBooksRejection(
    client.lookupIsbn("9780451524935"),
    "ISBN_NOT_FOUND",
    ISBN_NOT_FOUND_MESSAGE
  );
  assert.equal(invalidIsbnCalls.length, 1, "ISBN_NOT_FOUND must not be retried");
});
