// Suite T-W13 — módulo puro `js/wishlist/wishlistState.js`.
//
// AC-W05: normalización de documentos parciales (sin `NaN` ni
//         `undefined`) y búsqueda sin tildes ni mayúsculas.
// AC-W10: filtros combinables con AND y orden con nulos al final,
//         colación `es-ES`.
// AC-W11: estadísticas exactas (3 pendientes · 30,00 € pendientes ·
//         1 comprados · 5,00 € en total) en formato `es-ES` EUR.
// AC-W15: snapshot de impresión con `cat_other` al final y sin
//         secciones vacías.
//
// Sin red, sin mocks: el módulo es ESM puro y no importa nada.

import assert from "node:assert/strict";
import test from "node:test";

import {
  normalizeWishlistItem,
  filterWishlistItems,
  sortWishlistItems,
  computeWishlistStats,
  deriveWishlistPrintSnapshot,
} from "../../js/wishlist/wishlistState.js";

/** Mismo formateador que usa la vista (D-W05, REQ-W07). */
const eur = new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR" });

/** Resumen textual de `renderSummary()` (AC-W11). */
function summaryText(stats) {
  return [
    `${stats.pendingCount} pendientes`,
    `${eur.format(stats.pendingValue)} pendientes`,
    `${stats.purchasedCount} comprados`,
    `${eur.format(stats.purchasedValue)} en total`,
  ].join(" · ");
}

// -------------------------------------------------------------
// AC-W05 — normalización de docs parciales
// -------------------------------------------------------------

test("AC-W05 · normaliza documentos parciales sin NaN ni undefined", () => {
  const raw = {
    id: 42,
    title: undefined,
    price: NaN,
    currency: 42,
    priority: 123,
    categoryId: null,
    status: "done",
    sourceLibrary: "spotify",
    url: "   ",
    description: 7,
    addedAt: undefined,
    updatedAt: undefined,
  };

  const item = normalizeWishlistItem(raw);
  const values = Object.values(item);

  // Ningún campo visible es `undefined` ni un número no finito.
  assert.equal(
    values.some((v) => v === undefined),
    false,
    "AC-W05 · ningún valor undefined"
  );
  assert.equal(
    values.some((v) => typeof v === "number" && !Number.isFinite(v)),
    false,
    "AC-W05 · ningún NaN"
  );
  assert.equal(
    /NaN|undefined/.test(JSON.stringify(item)),
    false,
    "AC-W05 · el JSON serializado no contiene NaN ni undefined"
  );

  // Defaults exactos del contrato ALG-W01.
  assert.equal(item.id, "42");
  assert.equal(item.title, "");
  assert.equal(item.price, null);
  assert.equal(item.currency, "EUR");
  assert.equal(item.priority, "normal");
  assert.equal(item.categoryId, "cat_other");
  assert.equal(item.status, "pending");
  assert.equal(item.sourceLibrary, null);
  assert.equal(item.description, null);
  assert.equal(item.url, null);
  assert.equal(item.addedAt, null);
  assert.equal(item.updatedAt, null);
  assert.equal(item.titleNormalized, "");
});

test("AC-W05 · precios parciales se convierten o caen a null, nunca a NaN", () => {
  assert.equal(normalizeWishlistItem({ price: "12,50" }).price, 12.5);
  assert.equal(normalizeWishlistItem({ price: "20" }).price, 20);
  assert.equal(normalizeWishlistItem({ price: "abc" }).price, null);
  assert.equal(normalizeWishlistItem({ price: -3 }).price, null);
  assert.equal(normalizeWishlistItem({ price: "" }).price, null);
  assert.equal(normalizeWishlistItem({ price: null }).price, null);

  // El título recortado y su forma normalizada (NFD, sin tildes).
  const item = normalizeWishlistItem({ title: "  Bicicleta eléctrica  " });
  assert.equal(item.title, "Bicicleta eléctrica");
  assert.equal(item.titleNormalized, "bicicleta electrica");
});

test("AC-W05 · «bicicleta» o «BICICLETA» filtra solo la primera, sin tildes ni mayúsculas", () => {
  const items = [
    { id: "w1", title: "Bicicleta eléctrica", status: "pending" },
    { id: "w2", title: "Bici clásica", status: "pending" },
  ];

  for (const query of ["bicicleta", "BICICLETA", "BICIcleta"]) {
    const result = filterWishlistItems(items, { status: "all", query });
    assert.deepEqual(
      result.map((i) => i.id),
      ["w1"],
      `AC-W05 · query «${query}»`
    );
  }

  // Mayúsculas/tildes tampoco convierten «Bici clásica» en «bicicleta».
  assert.deepEqual(
    filterWishlistItems(items, { status: "all", query: "Bici CLÁSICA" }).map((i) => i.id),
    ["w2"]
  );
});

// -------------------------------------------------------------
// AC-W10 — filtros combinables + orden con nulos al final
// -------------------------------------------------------------

/** 8 ítems mezclados (AC-W10). */
const MIXED = [
  { id: "a1", title: "Portátil", status: "pending", categoryId: "cat_tech", priority: "high", price: 50 },
  { id: "a2", title: "Altavoz", status: "pending", categoryId: "cat_tech", priority: "high", price: null },
  { id: "a3", title: "Monitor", status: "pending", categoryId: "cat_tech", priority: "high", price: 30 },
  { id: "a4", title: "Ratón", status: "pending", categoryId: "cat_tech", priority: "normal", price: 99 },
  { id: "a5", title: "Teclado", status: "purchased", categoryId: "cat_tech", priority: "high", price: 10 },
  { id: "a6", title: "Novela", status: "pending", categoryId: "cat_books", priority: "high", price: 40 },
  { id: "a7", title: "Tablet", status: "pending", categoryId: "cat_tech", priority: "low", price: 20 },
  { id: "a8", title: "Webcam", status: "pending", categoryId: "cat_tech", priority: "high", price: 10 },
];

test("AC-W10 · estado + categoría + prioridad se combinan con AND y ordenan por price", () => {
  const combined = { status: "pending", categoryId: "cat_tech", priority: "high" };
  const filtered = filterWishlistItems(MIXED, combined);

  // Solo cumplen los tres criterios: a1, a2, a3, a8.
  assert.deepEqual(filtered.map((i) => i.id).sort(), ["a1", "a2", "a3", "a8"]);

  // Orden por price DESC: nulos al final, sin perder ningún ítem.
  const ordered = sortWishlistItems(filtered, "price", "desc");
  assert.deepEqual(
    ordered.map((i) => i.id),
    ["a1", "a3", "a8", "a2"],
    "AC-W10 · price null al final en desc"
  );
  assert.equal(ordered.length, 4);

  // Quitar un solo criterio abre la puerta correspondiente.
  assert.deepEqual(
    filterWishlistItems(MIXED, { ...combined, priority: "all" })
      .map((i) => i.id)
      .sort(),
    ["a1", "a2", "a3", "a4", "a7", "a8"],
    "AC-W10 · sin prioridad entran normal/low"
  );
  assert.deepEqual(
    filterWishlistItems(MIXED, { ...combined, categoryId: "all" })
      .map((i) => i.id)
      .sort(),
    ["a1", "a2", "a3", "a6", "a8"],
    "AC-W10 · sin categoría entra también a6 (cat_books)"
  );
  assert.equal(
    filterWishlistItems(MIXED, { ...combined, status: "purchased" }).length,
    1,
    "AC-W10 · estado comprado solo deja a5"
  );
});

test("AC-W10 · price null va al final en asc y desc, con desempate por título", () => {
  const items = [
    { id: "p1", title: "Diez", price: 10 },
    { id: "p2", title: "Sin precio", price: null },
    { id: "p3", title: "Treinta", price: 30 },
    { id: "p4", title: "Cinco", price: 5 },
    { id: "p5", title: "", price: 7 },
  ];

  assert.deepEqual(
    sortWishlistItems(items, "price", "asc").map((i) => i.id),
    ["p4", "p5", "p1", "p3", "p2"],
    "AC-W10 · nulls al final en asc"
  );
  assert.deepEqual(
    sortWishlistItems(items, "price", "desc").map((i) => i.id),
    ["p3", "p1", "p5", "p4", "p2"],
    "AC-W10 · nulls al final en desc"
  );
  // Sin dirección explícita el default de price es desc (ALG-W05).
  assert.deepEqual(
    sortWishlistItems(items, "price").map((i) => i.id),
    ["p3", "p1", "p5", "p4", "p2"],
    "AC-W10 · price default desc"
  );
  // Ningún ítem desaparece.
  assert.equal(sortWishlistItems(items, "price", "asc").length, items.length);
});

test("AC-W10 · orden por título con colación es-ES y vacíos al final", () => {
  const items = [
    { id: "t1", title: "Zurito" },
    { id: "t2", title: "Árbol" },
    { id: "t3", title: "Banana" },
    { id: "t4", title: "ñandú" },
    { id: "t5", title: "manzana" },
    { id: "t6", title: "   " },
  ];

  // es-ES: «Árbol» ordena por la letra base «a» (no por code point,
  // que dejaría «Zurito» primero) y «ñandú» va tras «manzana».
  assert.deepEqual(
    sortWishlistItems(items, "title", "asc").map((i) => i.id),
    ["t2", "t3", "t5", "t4", "t1", "t6"],
    "AC-W10 · title asc con Intl.Collator es-ES, vacío al final"
  );
  // En desc el vacío sigue al final (nulos nunca se intercambian).
  assert.deepEqual(
    sortWishlistItems(items, "title", "desc").map((i) => i.id),
    ["t1", "t4", "t5", "t3", "t2", "t6"],
    "AC-W10 · title desc con vacío al final"
  );
});

// -------------------------------------------------------------
// AC-W11 — estadísticas exactas
// -------------------------------------------------------------

test("AC-W11 · 3 pendientes · 30,00 € pendientes · 1 comprados · 5,00 € en total", () => {
  const items = [
    { id: "s1", status: "pending", price: 10 },
    { id: "s2", status: "pending", price: 20 },
    { id: "s3", status: "pending", price: null },
    { id: "s4", status: "purchased", price: 5 },
  ];

  const stats = computeWishlistStats(items);
  assert.deepEqual(stats, {
    pendingCount: 3,
    pendingValue: 30,
    purchasedCount: 1,
    purchasedValue: 5,
  });

  // Formato es-ES con coma decimal y espacio inseparable (U+00A0).
  assert.equal(eur.format(stats.pendingValue), "30,00\u00a0€");
  assert.equal(eur.format(stats.purchasedValue), "5,00\u00a0€");

  // Texto exacto del resumen (mismo ensamblaje que `renderSummary`).
  assert.equal(
    summaryText(stats),
    "3 pendientes \u00b7 30,00\u00a0€ pendientes \u00b7 1 comprados \u00b7 5,00\u00a0€ en total",
    "AC-W11 · literal exacto es-ES"
  );

  // El precio ausente suma 0, no NaN.
  assert.equal(Number.isFinite(stats.pendingValue), true);
});

test("AC-W11 · colección vacía ⇒ ceros, nunca NaN", () => {
  assert.deepEqual(computeWishlistStats([]), {
    pendingCount: 0,
    pendingValue: 0,
    purchasedCount: 0,
    purchasedValue: 0,
  });
  assert.deepEqual(computeWishlistStats(undefined), {
    pendingCount: 0,
    pendingValue: 0,
    purchasedCount: 0,
    purchasedValue: 0,
  });
});

// -------------------------------------------------------------
// AC-W15 — snapshot de impresión
// -------------------------------------------------------------

const CATEGORIES = [
  { id: "cat_tech", nameEs: "Tecnología" },
  { id: "cat_other", nameEs: "Otros" },
  { id: "cat_books", nameEs: "Libros" },
  { id: "cat_empty", nameEs: "Vacía" },
];

test("AC-W15 · snapshot con cat_other al final y sin secciones vacías", () => {
  const items = [
    { id: "i1", status: "pending", categoryId: "cat_tech", price: 10 },
    { id: "i2", status: "pending", categoryId: "cat_other", price: 20 },
    { id: "i3", status: "pending", categoryId: "cat_books", price: null },
    { id: "i4", status: "pending", categoryId: "cat_unknown", price: 3 },
    { id: "i5", status: "purchased", categoryId: "cat_tech", price: 100 },
    { id: "i6", status: "purchased", categoryId: "cat_other", price: 50 },
  ];

  const snapshot = deriveWishlistPrintSnapshot(items, CATEGORIES);
  const ids = snapshot.sections.map((s) => s.category.id);

  assert.equal(ids.at(-1), "cat_other", "AC-W15 · cat_other al final");
  assert.deepEqual(
    ids,
    ["cat_tech", "cat_books", "cat_unknown", "cat_other"],
    "AC-W15 · orden de secciones: lista, desconocidas, Otros"
  );

  // Sin secciones vacías: `cat_empty` no aparece y los comprados no.
  assert.equal(ids.includes("cat_empty"), false, "AC-W15 · sin secciones vacías");
  assert.equal(
    snapshot.sections.some((s) => s.items.length === 0),
    false,
    "AC-W15 · ninguna sección sin ítems"
  );

  // Solo pendientes, con subtotal de price no nulos.
  const tech = snapshot.sections.find((s) => s.category.id === "cat_tech");
  assert.deepEqual(
    tech.items.map((i) => i.id),
    ["i1"],
    "AC-W15 · los comprados quedan fuera"
  );
  assert.equal(tech.subtotal, 10);
  assert.equal(snapshot.sections.find((s) => s.category.id === "cat_books").subtotal, 0);
  assert.equal(
    snapshot.sections.find((s) => s.category.id === "cat_other").subtotal,
    20
  );
  // La categoría desconocida usa reserva con su propio id.
  const unknown = snapshot.sections.find((s) => s.category.id === "cat_unknown");
  assert.equal(unknown.category.nameEs, "cat_unknown");
  assert.equal(typeof snapshot.generatedAt, "string");
  assert.equal(Number.isNaN(Date.parse(snapshot.generatedAt)), false);
});

test("AC-W15 · snapshot vacío ⇒ { generatedAt, sections: [] } sin lanzar", () => {
  const snapshot = deriveWishlistPrintSnapshot([], []);
  assert.deepEqual(Object.keys(snapshot).sort(), ["generatedAt", "sections"]);
  assert.deepEqual(snapshot.sections, []);
  assert.equal(typeof snapshot.generatedAt, "string");
});
