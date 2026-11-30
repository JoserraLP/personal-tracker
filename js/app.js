// =============================================================
// app.js — Núcleo base del Personal Tracker.
//
// Alcance de este módulo:
//   1. Puerta de acceso con Google (spec 001): máquina de estados
//      loading → { login | allowed | denied } con los botones
//      Entrar / Salir / Volver y el aviso de acceso no autorizado.
//   2. Barra superior con los datos del usuario autenticado.
//   3. Área principal con el estado vacío inicial.
//   4. Navegación por categorías: las entradas «Películas»,
//      «Series», «Videojuegos», «Libros» y «Vinilos» alternan su
//      sección (`#movies-section`, `#series-section`,
//      `#games-section`, `#books-section` y `#vinyls-section`) de
//      forma **excluyente**, mantienen sincronizado `aria-expanded`
//      y el estado vacío `#app-empty` (UI-M01, UI-S01, UI-G01, UI-B01,
//      UI-V01, REQ-D2 MOD, REQ-D3 MOD).
//
// Convenciones:
//   - Módulos ESM sin build step (specs/00-overview.md §3, REQ-C1).
//   - Textos de UI en español (REQ-C3).
//   - `js/firebase.js` es el único punto que conoce las URLs del
//     CDN de Firebase; `js/allowed-emails.js` es la lista de
//     correos autorizados (control de acceso web).
//   - `js/movies/moviesView.js` orquesta la sección de películas,
//     `js/series/seriesView.js` la de series,
//     `js/games/gamesView.js` la de videojuegos,
//     `js/books/booksView.js` la de libros y
//     `js/vinyls/vinylsView.js` la de vinilos: este módulo solo las
//     monta y las desmonta al alternar la visibilidad.
// =============================================================

import { login, logout, watchAuthState } from "./firebase.js";
import { isEmailAllowed } from "./allowed-emails.js";
import { mountMovies, unmountMovies } from "./movies/moviesView.js";
import { mountSeries, unmountSeries } from "./series/seriesView.js";
import { mountGames, unmountGames } from "./games/gamesView.js";
import { mountBooks, unmountBooks } from "./books/booksView.js";
import { mountVinyls, unmountVinyls } from "./vinyls/vinylsView.js";

// -------------------------------------------------------------
// Referencias del DOM (app shell de index.html)
// -------------------------------------------------------------

/** Contenedores de la máquina de estados de acceso. */
const views = {
  loading: document.getElementById("view-loading"),
  login: document.getElementById("view-login"),
  allowed: document.getElementById("view-allowed"),
  denied: document.getElementById("view-denied"),
};

/** Aviso de error del login (#login-error). */
const loginError = document.getElementById("login-error");

/** Botones del shell. */
const btnLogin = document.getElementById("btn-login");
const btnLogout = document.getElementById("btn-logout");
const btnBack = document.getElementById("btn-back");

/** Datos del usuario en la barra superior. */
const userPhoto = document.getElementById("user-photo");
const userName = document.getElementById("user-name");
const userEmail = document.getElementById("user-email");

/** Estado vacío del área principal. */
const appEmpty = document.getElementById("app-empty");

/**
 * Entrada de navegación de la sección de películas (UI-M01, REQ-D2 MOD).
 * Es un `button` con `aria-expanded` que este módulo mantiene al día.
 */
const navMovies = document.getElementById("nav-movies");

/** Contenedor de la sección de películas (UI-M01). */
const moviesSection = document.getElementById("movies-section");

/**
 * Entrada de navegación de la sección de series (UI-S01, REQ-D2 MOD).
 * Es un `button` con `aria-expanded` que este módulo mantiene al día.
 */
const navSeries = document.getElementById("nav-series");

/** Contenedor de la sección de series (UI-S01). */
const seriesSection = document.getElementById("series-section");

/**
 * Entrada de navegación de la sección de videojuegos (UI-G01,
 * REQ-D2 MOD). Es un `button` con `aria-expanded` que este módulo
 * mantiene al día.
 */
const navGames = document.getElementById("nav-games");

/** Contenedor de la sección de videojuegos (UI-G01). */
const gamesSection = document.getElementById("games-section");

/**
 * Entrada de navegación de la sección de libros (UI-B01, REQ-D2 MOD).
 * Es un `button` con `aria-expanded` que este módulo mantiene al día.
 */
const navBooks = document.getElementById("nav-books");

/** Contenedor de la sección de libros (UI-B01). */
const booksSection = document.getElementById("books-section");

/**
 * Entrada de navegación de la sección de vinilos (UI-V01, REQ-D2 MOD).
 * Es un `button` con `aria-expanded` que este módulo mantiene al día.
 */
const navVinyls = document.getElementById("nav-vinyls");

/** Contenedor de la sección de vinilos (UI-V01). */
const vinylsSection = document.getElementById("vinyls-section");

/**
 * True tras rechazar un correo: la vista `denied` persiste aunque
 * el `logout()` automático dispare `watchAuthState` con null.
 * @type {boolean}
 */
let deniedAccess = false;

/**
 * True mientras la sección de películas está montada y visible. El
 * montaje y el desmontaje van ligados a la visibilidad: se monta al
 * mostrarla y se desmonta al ocultarla (T-M11).
 * @type {boolean}
 */
let moviesMounted = false;

/**
 * True mientras la sección de series está montada y visible. El
 * montaje y el desmontaje van ligados a la visibilidad: se monta al
 * mostrarla y se desmonta al ocultarla (T-S11).
 * @type {boolean}
 */
let seriesMounted = false;

/**
 * True mientras la sección de videojuegos está montada y visible. El
 * montaje y el desmontaje van ligados a la visibilidad: se monta al
 * mostrarla y se desmonta al ocultarla (T-G12).
 * @type {boolean}
 */
let gamesMounted = false;

/**
 * True mientras la sección de libros está montada y visible. El
 * montaje y el desmontaje van ligados a la visibilidad: se monta al
 * mostrarla y se desmonta al ocultarla (T-B13).
 * @type {boolean}
 */
let booksMounted = false;

/**
 * True mientras la sección de vinilos está montada y visible. El
 * montaje y el desmontaje van ligados a la visibilidad: se monta al
 * mostrarla y se desmonta al ocultarla (T-V13).
 * @type {boolean}
 */
let vinylsMounted = false;

// -------------------------------------------------------------
// Máquina de estados
// -------------------------------------------------------------

/**
 * Muestra una única vista del shell y oculta las demás.
 * @param {"loading" | "login" | "allowed" | "denied"} name
 * @returns {void}
 */
function show(name) {
  Object.entries(views).forEach(([key, view]) => {
    if (view) view.hidden = key !== name;
  });
}

/**
 * Muestra u oculta el aviso de error del login (#login-error).
 * @param {string} message Texto del error; "" lo oculta.
 * @returns {void}
 */
function setLoginError(message) {
  if (!loginError) return;
  loginError.textContent = message;
  loginError.hidden = !message;
}

/**
 * Rellena la barra superior con los datos del usuario autenticado.
 * @param {import("https://www.gstatic.com/firebasejs/10.13.0/firebase-auth.js").User} user
 * @returns {void}
 */
function renderAllowed(user) {
  const name = user.displayName || user.email || "invitado";

  if (userName) userName.textContent = name;
  if (userEmail) userEmail.textContent = user.email || "";

  if (userPhoto) {
    if (user.photoURL) {
      userPhoto.src = user.photoURL;
      userPhoto.alt = `Foto de ${name}`;
      userPhoto.hidden = false;
    } else {
      userPhoto.hidden = true;
    }
  }

  // El estado vacío del área principal solo se muestra cuando no hay
  // ninguna sección abierta (REQ-D3 MOD).
  if (appEmpty) appEmpty.hidden = isAnySectionVisible();
}

// -------------------------------------------------------------
// Secciones de categoría (UI-M01, UI-S01, UI-G01, UI-B01, UI-V01,
// REQ-D2 MOD, REQ-D3 MOD)
// -------------------------------------------------------------

/**
 * Etiqueta en español de cada sección de categoría, para los avisos
 * de consola (REQ-C3).
 * @type {Readonly<Record<"movies" | "series" | "games" | "books" | "vinyls", string>>}
 */
const SECTION_LABELS = Object.freeze({
  movies: "películas",
  series: "series",
  games: "videojuegos",
  books: "libros",
  vinyls: "vinilos",
});

/**
 * True si alguna sección de categoría está visible. El estado vacío
 * `#app-empty` se oculta mientras lo haya (REQ-D3 MOD).
 *
 * Una sección montada siempre está visible: el montaje y el
 * desmontaje van ligados a la visibilidad, así que basta con mirar
 * los indicadores de montaje.
 *
 * @returns {boolean}
 */
function isAnySectionVisible() {
  return moviesMounted || seriesMounted || gamesMounted || booksMounted || vinylsMounted;
}

/**
 * Monta la vista de una sección de categoría.
 *
 * Un fallo de montaje no debe romper el shell: se avisa por consola
 * y la sección sigue oculta (con `#app-empty` a la vista).
 *
 * @param {"movies" | "series" | "games" | "books" | "vinyls"} kind Sección a montar.
 * @returns {boolean} True si la vista ha quedado montada.
 */
function mountSection(kind) {
  try {
    if (kind === "movies") {
      mountMovies();
    } else if (kind === "series") {
      mountSeries();
    } else if (kind === "games") {
      mountGames();
    } else if (kind === "books") {
      mountBooks();
    } else {
      mountVinyls();
    }
    return true;
  } catch (error) {
    console.warn(`No se pudo montar la sección de ${SECTION_LABELS[kind]}.`, error);
    return false;
  }
}

/**
 * Desmonta la vista de una sección de categoría para cancelar sus
 * suscripciones a Firestore y sus temporizadores.
 *
 * @param {"movies" | "series" | "games" | "books" | "vinyls"} kind Sección a desmontar.
 * @returns {void}
 */
function unmountSection(kind) {
  try {
    if (kind === "movies") {
      unmountMovies();
    } else if (kind === "series") {
      unmountSeries();
    } else if (kind === "games") {
      unmountGames();
    } else if (kind === "books") {
      unmountBooks();
    } else {
      unmountVinyls();
    }
  } catch (error) {
    console.warn(`No se pudo desmontar la sección de ${SECTION_LABELS[kind]}.`, error);
  }
}

/**
 * Activa una sección de categoría de forma **excluyente** (REQ-D2
 * MOD): al mostrar una se pliegan las demás, se sincroniza
 * `aria-expanded` de su entrada de navegación y se actualiza el
 * estado vacío `#app-empty` (REQ-D3 MOD).
 *
 * Al mostrarse se monta la vista (`mountMovies` / `mountSeries` /
 * `mountGames` / `mountBooks` / `mountVinyls`) y al ocultarse se
 * desmonta (`unmountMovies` / `unmountSeries` / `unmountGames` /
 * `unmountBooks` / `unmountVinyls`).
 *
 * @param {"movies" | "series" | "games" | "books" | "vinyls" | null} kind Sección a
 *   mostrar; `null` pliega todas.
 * @returns {void}
 */
function setActiveSection(kind) {
  const moviesWanted = kind === "movies";
  const seriesWanted = kind === "series";
  const gamesWanted = kind === "games";
  const booksWanted = kind === "books";
  const vinylsWanted = kind === "vinyls";

  // --- Montaje y desmontaje -------------------------------------
  if (moviesWanted) {
    if (!moviesMounted) moviesMounted = mountSection("movies");
  } else if (moviesMounted) {
    unmountSection("movies");
    moviesMounted = false;
  }

  if (seriesWanted) {
    if (!seriesMounted) seriesMounted = mountSection("series");
  } else if (seriesMounted) {
    unmountSection("series");
    seriesMounted = false;
  }

  if (gamesWanted) {
    if (!gamesMounted) gamesMounted = mountSection("games");
  } else if (gamesMounted) {
    unmountSection("games");
    gamesMounted = false;
  }

  if (booksWanted) {
    if (!booksMounted) booksMounted = mountSection("books");
  } else if (booksMounted) {
    unmountSection("books");
    booksMounted = false;
  }

  if (vinylsWanted) {
    if (!vinylsMounted) vinylsMounted = mountSection("vinyls");
  } else if (vinylsMounted) {
    unmountSection("vinyls");
    vinylsMounted = false;
  }

  // --- Visibilidad y `aria-expanded` ----------------------------
  // La sección solo queda visible si su vista está montada.
  const moviesShown = moviesWanted && moviesMounted;
  const seriesShown = seriesWanted && seriesMounted;
  const gamesShown = gamesWanted && gamesMounted;
  const booksShown = booksWanted && booksMounted;
  const vinylsShown = vinylsWanted && vinylsMounted;

  if (moviesSection) moviesSection.hidden = !moviesShown;
  if (navMovies) navMovies.setAttribute("aria-expanded", moviesShown ? "true" : "false");

  if (seriesSection) seriesSection.hidden = !seriesShown;
  if (navSeries) navSeries.setAttribute("aria-expanded", seriesShown ? "true" : "false");

  if (gamesSection) gamesSection.hidden = !gamesShown;
  if (navGames) navGames.setAttribute("aria-expanded", gamesShown ? "true" : "false");

  if (booksSection) booksSection.hidden = !booksShown;
  if (navBooks) navBooks.setAttribute("aria-expanded", booksShown ? "true" : "false");

  if (vinylsSection) vinylsSection.hidden = !vinylsShown;
  if (navVinyls) navVinyls.setAttribute("aria-expanded", vinylsShown ? "true" : "false");

  // REQ-D3 (MOD): `#app-empty` se oculta mientras `#movies-section`,
  // `#series-section`, `#games-section`, `#books-section` o
  // `#vinyls-section` estén visibles y vuelve al plegarlas. Su texto
  // no cambia.
  if (appEmpty) {
    appEmpty.hidden =
      moviesShown || seriesShown || gamesShown || booksShown || vinylsShown;
  }
}

/**
 * Devuelve las secciones de categoría a su estado inicial (ocultas y
 * sin montar). Se usa al empezar o terminar una sesión para no dejar
 * suscripciones vivas ni una sección abierta de la sesión anterior.
 *
 * @returns {void}
 */
function resetSections() {
  setActiveSection(null);
}

// -------------------------------------------------------------
// Handlers
// -------------------------------------------------------------

btnLogin?.addEventListener("click", async () => {
  setLoginError("");
  if (btnLogin) btnLogin.disabled = true;
  try {
    await login();
  } catch {
    setLoginError("No se pudo iniciar sesión con Google (popup bloqueado o cancelado).");
  } finally {
    if (btnLogin) btnLogin.disabled = false;
  }
});

btnLogout?.addEventListener("click", () => {
  logout().catch(() => {
    // La sesión ya puede estar cerrada: la vista de login se
    // muestra igualmente desde el observador de estado.
  });
});

btnBack?.addEventListener("click", () => {
  deniedAccess = false;
  show("login");
});

// «Películas»: alterna la visibilidad de `#movies-section` de forma
// excluyente con `#series-section` (UI-M01, REQ-D2 MOD, REQ-D3 MOD,
// AC-M17).
navMovies?.addEventListener("click", () => {
  const isHidden = moviesSection ? moviesSection.hidden : !moviesMounted;
  setActiveSection(isHidden ? "movies" : null);
});

// «Series»: alterna la visibilidad de `#series-section` de forma
// excluyente con `#movies-section` (UI-S01, REQ-D2 MOD, REQ-D3 MOD,
// AC-S23).
navSeries?.addEventListener("click", () => {
  const isHidden = seriesSection ? seriesSection.hidden : !seriesMounted;
  setActiveSection(isHidden ? "series" : null);
});

// «Videojuegos»: alterna la visibilidad de `#games-section` de forma
// excluyente con `#movies-section` y `#series-section` (UI-G01,
// REQ-D2 MOD, REQ-D3 MOD, AC-G25).
navGames?.addEventListener("click", () => {
  const isHidden = gamesSection ? gamesSection.hidden : !gamesMounted;
  setActiveSection(isHidden ? "games" : null);
});

// «Libros»: alterna la visibilidad de `#books-section` de forma
// excluyente con `#movies-section`, `#series-section` y
// `#games-section` (UI-B01, REQ-D2 MOD, REQ-D3 MOD, AC-B24).
navBooks?.addEventListener("click", () => {
  const isHidden = booksSection ? booksSection.hidden : !booksMounted;
  setActiveSection(isHidden ? "books" : null);
});

// «Vinilos»: alterna la visibilidad de `#vinyls-section` de forma
// excluyente con `#movies-section`, `#series-section`,
// `#games-section` y `#books-section` (UI-V01, REQ-D2 MOD,
// REQ-D3 MOD, AC-V24, AC-V25).
navVinyls?.addEventListener("click", () => {
  const isHidden = vinylsSection ? vinylsSection.hidden : !vinylsMounted;
  setActiveSection(isHidden ? "vinyls" : null);
});

// -------------------------------------------------------------
// Observador de sesión
// -------------------------------------------------------------

watchAuthState(async (user) => {
  if (!user) {
    // Al cerrar la sesión se desmontan las secciones de categoría:
    // sus suscripciones a Firestore dejan de vivir.
    resetSections();
    show(deniedAccess ? "denied" : "login");
    return;
  }

  if (!isEmailAllowed(user.email)) {
    deniedAccess = true;
    show("denied");
    try {
      await logout();
    } catch {
      // Sesión residual: la vista de rechazo ya está activa.
    }
    return;
  }

  deniedAccess = false;
  // Cada sesión empieza con el estado vacío y las secciones de
  // categoría plegadas.
  resetSections();
  renderAllowed(user);
  show("allowed");
});
