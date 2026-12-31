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
//      «Series», «Videojuegos», «Libros», «Vinilos», «Lista de
//      deseos», «Experiencias» y «Frases» alternan su sección
//      (`#movies-section`, `#series-section`, `#games-section`,
//      `#books-section`, `#vinyls-section`, `#wishlist-section`,
//      `#experiences-section` y `#quotes-section`) de forma
//      **excluyente**, mantienen sincronizado `aria-expanded` y el
//      estado vacío `#app-empty` (UI-M01, UI-S01, UI-G01, UI-B01,
//      UI-V01, UI-W01, UI-E01, UI-Q09, REQ-D2 MOD, REQ-D3 MOD).
//   5. Botón «Modo Ruleta» (`#experiences-roulette-open`): solo es
//      visible mientras `#experiences-section` está activa (UI-E02).
//
// Convenciones:
//   - Módulos ESM sin build step (specs/00-overview.md §3, REQ-C1).
//   - Textos de UI en español (REQ-C3).
//   - `js/firebase.js` es el único punto que conoce las URLs del
//     CDN de Firebase; la puerta de acceso web es la allowlist
//     dinámica de Firestore (`js/admin/allowlistRepository.js`,
//     REQ-L02, ALG-L06). `js/allowed-emails.js` queda deprecado y ya
//     no es la puerta (D-L02).
//   - `js/movies/moviesView.js` orquesta la sección de películas,
//     `js/series/seriesView.js` la de series,
//     `js/games/gamesView.js` la de videojuegos,
//     `js/books/booksView.js` la de libros y
//     `js/vinyls/vinylsView.js` la de vinilos: este módulo solo las
//     monta y las desmonta al alternar la visibilidad.
//   - La sección de lista de deseos (`js/wishlist/wishlistView.js`,
//     T-W08) y la de experiencias (`js/experiences/experiencesView.js`,
//     T-E08) se cargan en diferido con `import()` dinámico: sus
//     módulos todavía no existen y el shell no debe depender de ellos.
//     La sección se abre con su esqueleto de HTML y la vista se monta
//     en cuanto el módulo llega (REQ-W10, REQ-E09, AC-W14, AC-E13).
//   - La sección de frases (`quotesView.js`, T-Q10) sigue el mismo
//     patrón: `import()` dinámico, sin ningún import estático de
//     `js/quotes/*`, y la vista solo se descarga al activar la sección
//     (UI-Q09, NFR-Q02, AC-NFRQ2-1).
// =============================================================

import { login, logout, watchAuthState } from "./firebase.js";
import { checkEmailAllowed } from "./admin/allowlistRepository.js";
import { initAdminView } from "./admin/adminView.js";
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
 * Entrada de navegación de la sección de lista de deseos (UI-W01,
 * REQ-W10, REQ-D2 MOD). Es un `button` con `aria-expanded` que este
 * módulo mantiene al día.
 */
const navWishlist = document.getElementById("nav-wishlist");

/** Contenedor de la sección de lista de deseos (UI-W01). */
const wishlistSection = document.getElementById("wishlist-section");

/**
 * Aviso general de la sección de lista de deseos (`role="alert"`).
 * Lo usa este módulo para informar de que la vista aún no está
 * disponible y la vista de lista de deseos para sus propios avisos.
 */
const wishlistError = document.getElementById("wishlist-error");

/**
 * Entrada de navegación de la sección de experiencias (UI-E01,
 * REQ-E09, REQ-D2 MOD). Es un `button` con `aria-expanded` que este
 * módulo mantiene al día.
 */
const navExperiences = document.getElementById("nav-experiences");

/** Contenedor de la sección de experiencias (UI-E01). */
const experiencesSection = document.getElementById("experiences-section");

/**
 * Entrada de navegación de la sección de frases (UI-Q09, REQ-D2 MOD).
 * Es un `button` con `aria-expanded` que este módulo mantiene al día.
 */
const navQuotes = document.getElementById("nav-quotes");

/** Contenedor de la sección de frases (UI-Q09). */
const quotesSection = document.getElementById("quotes-section");

/**
 * Botón «Modo Ruleta» de la barra superior (UI-E02). Solo es visible
 * mientras `#experiences-section` está activa.
 */
const experiencesRouletteOpen = document.getElementById("experiences-roulette-open");

/**
 * Aviso general de la sección de experiencias (`role="alert"`).
 * Lo usa este módulo para informar de que la vista aún no está
 * disponible y la vista de experiencias para sus propios avisos.
 */
const experiencesError = document.getElementById("experiences-error");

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

/**
 * Funciones de la vista de lista de deseos. Se rellenan en diferido:
 * `js/wishlist/wishlistView.js` todavía no existe (T-W08) y el shell
 * no puede depender de un módulo ausente (REQ-W10, AC-W14).
 * @type {null | { mountWishlist: () => void, unmountWishlist: () => void }}
 */
let wishlistView = null;

/**
 * Carga en curso de `js/wishlist/wishlistView.js`, para no lanzar
 * varias cargas a la vez.
 * @type {null | Promise<boolean>}
 */
let wishlistViewLoading = null;

/**
 * True mientras la sección de lista de deseos está abierta. La
 * visibilidad no depende del montaje: la vista se carga en diferido
 * (T-W08) y la sección se abre con su esqueleto de HTML.
 * @type {boolean}
 */
let wishlistActive = false;

/**
 * True mientras la vista de lista de deseos está montada. El montaje
 * y el desmontaje van ligados a la visibilidad (UI-W01, AC-W14).
 * @type {boolean}
 */
let wishlistMounted = false;

/**
 * Funciones de la vista de experiencias. Se rellenan en diferido:
 * `js/experiences/experiencesView.js` todavía no existe (T-E08) y el
 * shell no puede depender de un módulo ausente (REQ-E09, AC-E13).
 *
 * `setArtistProfileDataProvider` es opcional: el shell solo lo usa si el
 * módulo lo expone (REQ-APP-01).
 * @type {null | {
 *   mountExperiences: (uid?: string | null) => void,
 *   unmountExperiences: () => void,
 *   setArtistProfileDataProvider?: (provider: ArtistProfileDataProvider) => void,
 * }}
 */
let experiencesView = null;

/**
 * Carga en curso de `js/experiences/experiencesView.js`, para no
 * lanzar varias cargas a la vez.
 * @type {null | Promise<boolean>}
 */
let experiencesViewLoading = null;

/**
 * True mientras la sección de experiencias está abierta. La visibilidad
 * no depende del montaje: la vista se carga en diferido (T-E08) y la
 * sección se abre con su esqueleto de HTML.
 * @type {boolean}
 */
let experiencesActive = false;

/**
 * True mientras la vista de experiencias está montada. El montaje y el
 * desmontaje van ligados a la visibilidad (UI-E01, AC-E13).
 * @type {boolean}
 */
let experiencesMounted = false;

/**
 * Funciones de la vista de frases. Se rellenan en diferido:
 * `js/quotes/quotesView.js` todavía no existe (T-Q10) y el shell no
 * puede depender de un módulo ausente (UI-Q09, NFR-Q02).
 *
 * El módulo publica `mountSection(uid)` y `unmountSection()` asíncronas
 * (UI-Q09): las invoca el shell al montar y desmontar la sección.
 * @type {null | { mountSection: (uid: string) => Promise<void>, unmountSection: () => Promise<void> }}
 */
let quotesView = null;

/**
 * Carga en curso de `js/quotes/quotesView.js`, para no lanzar varias
 * cargas a la vez.
 * @type {null | Promise<boolean>}
 */
let quotesViewLoading = null;

/**
 * True mientras la sección de frases está abierta. La visibilidad no
 * depende del montaje: la vista se carga en diferido (T-Q10) y la
 * sección se abre con su esqueleto de HTML.
 * @type {boolean}
 */
let quotesActive = false;

/**
 * True mientras la vista de frases está montada. El montaje y el
 * desmontaje van ligados a la visibilidad (UI-Q09, AC-D3-Q2).
 * @type {boolean}
 */
let quotesMounted = false;

/**
 * True mientras el montaje de la vista de frases está en curso. Evita
 * lanzar dos montajes a la vez cuando la sección se abre y se cierra
 * deprisa (el módulo se monta de forma asíncrona, UI-Q09).
 * @type {boolean}
 */
let quotesMountPending = false;

/**
 * Token de montaje de la sección de frases. Cada activación lo
 * invalida: un montaje que llega tarde de una activación anterior se
 * desmonta en vez de dejar listeners huérfanos (AC-D3-Q2).
 * @type {number}
 */
let quotesMountToken = 0;

/**
 * Montaje de la vista de frases en vuelo. Los montajes se encadenan
 * sobre esta promesa para que la vista nunca se monte dos veces a la
 * vez (UI-Q09).
 * @type {null | Promise<void>}
 */
let quotesMountTask = null;

/**
 * Identificador del usuario de la sesión (`uid`). Lo entrega el
 * observador de sesión y se lo pasa el shell a la vista de frases al
 * montarla (`mountSection(uid)`, UI-Q09).
 * @type {string}
 */
let currentUserUid = "";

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
// UI-W01, UI-E01, UI-Q09, REQ-D2 MOD, REQ-D3 MOD)
// -------------------------------------------------------------

/**
 * Identificador de una sección de categoría del shell.
 * @typedef {"movies" | "series" | "games" | "books" | "vinyls" | "wishlist" | "experiences" | "quotes"} SectionKind
 */

/**
 * Etiqueta en español de cada sección de categoría, para los avisos
 * de consola (REQ-C3).
 * @type {Readonly<Record<SectionKind, string>>}
 */
const SECTION_LABELS = Object.freeze({
  movies: "películas",
  series: "series",
  games: "videojuegos",
  books: "libros",
  vinyls: "vinilos",
  wishlist: "lista de deseos",
  experiences: "experiencias",
  quotes: "frases",
});

/**
 * True si alguna sección de categoría está visible. El estado vacío
 * `#app-empty` se oculta mientras lo haya (REQ-D3 MOD).
 *
 * Una sección montada siempre está visible: el montaje y el
 * desmontaje van ligados a la visibilidad, así que basta con mirar
 * los indicadores de montaje. La lista de deseos, la de experiencias
 * y la de frases son la excepción: su vista se carga en diferido
 * (T-W08, T-E08, T-Q10) y la sección se abre con su esqueleto de
 * HTML, de modo que mandan `wishlistActive`, `experiencesActive` y
 * `quotesActive`.
 *
 * @returns {boolean}
 */
function isAnySectionVisible() {
  return (
    moviesMounted ||
    seriesMounted ||
    gamesMounted ||
    booksMounted ||
    vinylsMounted ||
    wishlistActive ||
    experiencesActive ||
    quotesActive
  );
}

/**
 * Carga en diferido la vista de lista de deseos.
 *
 * `js/wishlist/wishlistView.js` todavía no existe (T-W08), así que la
 * carga se hace con `import()` dinámico y su fallo se captura: el
 * shell sigue funcionando y no se ensucia la consola (REQ-W10,
 * AC-W14). El error se comunica al usuario con un aviso dentro de
 * la sección (`#wishlist-error`).
 *
 * @returns {Promise<boolean>} True si la vista queda disponible.
 */
function loadWishlistView() {
  if (wishlistView) return Promise.resolve(true);
  if (!wishlistViewLoading) {
    wishlistViewLoading = import("./wishlist/wishlistView.js")
      .then((module) => {
        wishlistView = module;
        return true;
      })
      .catch(() => {
        // El módulo todavía no existe: se reintenta en la siguiente
        // pulsación y el shell no se rompe.
        wishlistViewLoading = null;
        return false;
      });
  }
  return wishlistViewLoading;
}

/**
 * Monta la vista de lista de deseos. Solo se llama cuando su módulo
 * ya está cargado (`wishlistView`).
 * @returns {void}
 */
function mountWishlistView() {
  if (!wishlistView || typeof wishlistView.mountWishlist !== "function") {
    throw new Error("La vista de lista de deseos no está cargada.");
  }
  wishlistView.mountWishlist();
}

/**
 * Desmonta la vista de lista de deseos para cancelar sus
 * suscripciones a Firestore y sus temporizadores.
 * @returns {void}
 */
function unmountWishlistView() {
  if (!wishlistView || typeof wishlistView.unmountWishlist !== "function") return;
  wishlistView.unmountWishlist();
}

/**
 * Muestra u oculta el aviso general de la sección de lista de deseos
 * (`#wishlist-error`, `role="alert"`). "" lo oculta.
 * @param {string} message Texto del aviso; "" lo oculta.
 * @returns {void}
 */
function showWishlistNotice(message) {
  if (!wishlistError) return;
  wishlistError.textContent = message;
  wishlistError.hidden = !message;
}

/**
 * Carga en diferido la vista de experiencias.
 *
 * `js/experiences/experiencesView.js` todavía no existe (T-E08), así que
 * la carga se hace con `import()` dinámico y su fallo se captura: el
 * shell sigue funcionando y no se ensucia la consola (REQ-E09,
 * AC-E13). El error se comunica al usuario con un aviso dentro de la
 * sección (`#experiences-error`).
 *
 * @returns {Promise<boolean>} True si la vista queda disponible.
 */
function loadExperiencesView() {
  if (experiencesView) return Promise.resolve(true);
  if (!experiencesViewLoading) {
    experiencesViewLoading = import("./experiences/experiencesView.js")
      .then((module) => {
        experiencesView = module;
        // REQ-APP-01: el proveedor del perfil de artista se registra
        // una sola vez, con el módulo ya cargado (import diferido).
        registerArtistProfileDataProvider();
        return true;
      })
      .catch(() => {
        // El módulo todavía no existe: se reintenta en la siguiente
        // pulsación y el shell no se rompe.
        experiencesViewLoading = null;
        return false;
      });
  }
  return experiencesViewLoading;
}

/**
 * Monta la vista de experiencias. Solo se llama cuando su módulo ya
 * está cargado (`experiencesView`).
 *
 * La vista recibe el `uid` de la sesión (REQ-APP-01): lo usa para el
 * autocomplete de artistas en cache. Sin sesión (`null`) la vista
 * degrada a solo remoto y lo avisa por consola.
 *
 * @returns {void}
 */
function mountExperiencesView() {
  if (
    !experiencesView ||
    typeof experiencesView.mountExperiences !== "function"
  ) {
    throw new Error("La vista de experiencias no está cargada.");
  }
  experiencesView.mountExperiences(currentUserUid || null);
}

/**
 * Desmonta la vista de experiencias para cancelar sus suscripciones a
 * Firestore y sus temporizadores.
 * @returns {void}
 */
function unmountExperiencesView() {
  if (
    !experiencesView ||
    typeof experiencesView.unmountExperiences !== "function"
  ) {
    return;
  }
  experiencesView.unmountExperiences();
}

/* ------------------------------------------------------------------ */
/* Proveedor de datos del perfil de artista (REQ-APP-01, REQ-UI-03)  */
/* ------------------------------------------------------------------ */

/**
 * Proveedor de los datos del perfil de un artista (REQ-UI-03).
 *
 * Recibe el artista y resuelve sus vinilos y sus experiencias.
 *
 * @typedef {(artist: { name?: string }) => Promise<{ vinyls: Array<Record<string, unknown>>, experiences: Array<Record<string, unknown>> }>}
 */

/**
 * True cuando el proveedor ya se ha registrado en la vista de
 * experiencias: se registra una sola vez (REQ-APP-01).
 * @type {boolean}
 */
let artistProfileProviderRegistered = false;

/**
 * True cuando el proveedor ya se ha registrado en la vista de
 * vinilos: se registra una sola vez (REQ-APP-01).
 * @type {boolean}
 */
let vinylsArtistProfileProviderRegistered = false;

/**
 * Registra en la vista de experiencias el proveedor de los datos del
 * perfil de un artista (REQ-APP-01, REQ-UI-03).
 *
 * La vista nunca lee por sí misma el repositorio de los otros módulos:
 * el shell le inyecta el proveedor. El registro es idempotente y usa
 * el módulo ya cargado en diferido (`loadExperiencesView`), así que el
 * shell no depende de un módulo ausente (T-E08, REQ-E09).
 *
 * @returns {void}
 */
function registerArtistProfileDataProvider() {
  if (artistProfileProviderRegistered) return;
  const setter =
    experiencesView && experiencesView.setArtistProfileDataProvider;
  // Un módulo que no expone el registro (una versión anterior) no es un
  // fallo: el shell sigue funcionando y no ensucia la consola.
  if (typeof setter !== "function") return;

  artistProfileProviderRegistered = true;
  setter(artistProfileDataProvider);
}

/**
 * Registra en la vista de vinilos el proveedor de los datos del perfil
 * de un artista (REQ-APP-01, REQ-UI-03).
 *
 * Es el mismo proveedor que se inyecta en la vista de experiencias: la
 * vista de vinilos no lee por sí misma el repositorio de las
 * experiencias (REQ-APP-01). El módulo se resuelve con un `import()`
 * dinámico —igual que el resto de vistas en diferido— para no añadir
 * un import estático de `js/vinyls/*` al shell, y el registro es
 * idempotente: si el módulo no expone el registro (una versión
 * anterior), el shell sigue funcionando sin ensuciar la consola.
 *
 * @returns {Promise<void>}
 */
async function registerVinylsArtistProfileDataProvider() {
  if (vinylsArtistProfileProviderRegistered) return;
  try {
    const module = await import("./vinyls/vinylsView.js");
    const setter = module.setVinylsArtistProfileDataProvider;
    if (typeof setter !== "function") return;

    vinylsArtistProfileProviderRegistered = true;
    setter(artistProfileDataProvider);
  } catch (error) {
    console.warn(
      "[experiencias] No se pudo registrar el proveedor del perfil del artista en los vinilos.",
      error
    );
  }
}

/**
 * Lee los vinilos de la biblioteca para el perfil de un artista.
 *
 * @returns {Promise<Array<Record<string, unknown>>>}
 */
async function readVinylsForArtistProfile() {
  try {
    const { listVinyls } = await import("./vinyls/vinylsRepository.js");
    const vinyls = await listVinyls();
    return Array.isArray(vinyls) ? vinyls : [];
  } catch (error) {
    console.warn(
      "[experiencias] No se pudieron leer los vinilos del artista.",
      error,
    );
    return [];
  }
}

/**
 * Lee las experiencias para el perfil de un artista.
 *
 * @returns {Promise<Array<Record<string, unknown>>>}
 */
async function readExperiencesForArtistProfile() {
  try {
    const { listExperiences } = await import(
      "./experiences/experiencesRepository.js"
    );
    const experiences = await listExperiences();
    return Array.isArray(experiences) ? experiences : [];
  } catch (error) {
    console.warn(
      "[experiencias] No se pudieron leer las experiencias del artista.",
      error,
    );
    return [];
  }
}

/**
 * Proveedor de los datos del perfil de un artista (REQ-APP-01).
 *
 * Nunca rechaza: como mucho resuelve con las listas vacías, para que
 * el perfil se abra siempre (AC-APP-01-a).
 *
 * @param {{ name?: string }} artist Artista cuyo perfil se abre.
 * @returns {Promise<{ vinyls: Array<Record<string, unknown>>, experiences: Array<Record<string, unknown>> }>}
 */
async function artistProfileDataProvider(artist) {
  try {
    const [vinyls, experiences] = await Promise.all([
      readVinylsForArtistProfile(),
      readExperiencesForArtistProfile(),
    ]);
    return { vinyls, experiences };
  } catch (error) {
    console.warn(
      "[experiencias] No se pudieron obtener los datos del artista.",
      error,
    );
    return { vinyls: [], experiences: [] };
  }
}

/**
 * Muestra u oculta el aviso general de la sección de experiencias
 * (`#experiences-error`, `role="alert"`). "" lo oculta.
 * @param {string} message Texto del aviso; "" lo oculta.
 * @returns {void}
 */
function showExperiencesNotice(message) {
  if (!experiencesError) return;
  experiencesError.textContent = message;
  experiencesError.hidden = !message;
}

/**
 * Carga en diferido la vista de frases.
 *
 * `js/quotes/quotesView.js` todavía no existe (T-Q10), así que la
 * carga se hace con `import()` dinámico y su fallo se captura: el
 * shell sigue funcionando y no se ensucia la consola (UI-Q09,
 * NFR-Q02, AC-NFRQ2-1). El error se reintenta en la siguiente
 * pulsación, cuando el módulo ya esté publicado.
 *
 * @returns {Promise<boolean>} True si la vista queda disponible.
 */
function loadQuotesView() {
  if (quotesView) return Promise.resolve(true);
  if (!quotesViewLoading) {
    quotesViewLoading = import("./quotes/quotesView.js")
      .then((module) => {
        quotesView = module;
        return true;
      })
      .catch(() => {
        // El módulo todavía no existe: se reintenta en la siguiente
        // pulsación y el shell no se rompe.
        quotesViewLoading = null;
        return false;
      });
  }
  return quotesViewLoading;
}

/**
 * Monta la vista de frases. Solo se llama cuando su módulo ya está
 * cargado (`quotesView`).
 *
 * El módulo expone `mountSection(uid)` y `unmountSection()` asíncronas
 * (UI-Q09): el shell les pasa el `uid` de la sesión y espera al
 * montaje para saber si la vista ha quedado lista.
 *
 * @param {string} uid Identificador del usuario de la sesión.
 * @returns {Promise<void>}
 */
async function mountQuotesView(uid) {
  if (!quotesView || typeof quotesView.mountSection !== "function") {
    throw new Error("La vista de frases no está cargada.");
  }
  await quotesView.mountSection(uid);
}

/**
 * Desmonta la vista de frases para cancelar sus suscripciones a
 * Firestore y sus temporizadores.
 *
 * @returns {Promise<void>}
 */
async function unmountQuotesView() {
  if (!quotesView || typeof quotesView.unmountSection !== "function") return;
  await quotesView.unmountSection();
}

/**
 * Monta la vista de frases si su módulo está disponible y la sección
 * sigue abierta.
 *
 * El montaje es asíncrono (`mountSection(uid)`), así que se protege
 * con dos mecanismos: los montajes se encadenan (nunca hay dos en
 * vuelo a la vez, así la vista no se monta dos veces) y cada montaje
 * lleva un token de activación: si la sección se pliega o se reabre
 * mientras el módulo se carga, el montaje que llega tarde se descarta
 * y se desmonta, de modo que nunca quedan listeners huérfanos
 * (UI-Q09, AC-D3-Q2).
 *
 * @param {number} token Token de la activación que pide el montaje.
 * @returns {Promise<void>}
 */
async function ensureQuotesMounted(token) {
  if (quotesMounted) return;

  // Se encadena con el montaje anterior: solo uno está en vuelo.
  const previous = quotesMountTask ?? Promise.resolve();
  const task = previous.then(() => runQuotesMount(token));
  quotesMountTask = task.catch(() => {});
  await task;
}

/**
 * Intento real de montaje de la vista de frases.
 *
 * @param {number} token Token de la activación que pide el montaje.
 * @returns {Promise<void>}
 */
async function runQuotesMount(token) {
  if (quotesMounted || !quotesActive) return;
  quotesMountPending = true;

  let mounted = false;

  try {
    const available = await loadQuotesView();
    if (!available) {
      // El módulo todavía no existe (T-Q10): se reintenta en la
      // siguiente pulsación y la sección sigue con su esqueleto.
      return;
    }
    if (!quotesActive || token !== quotesMountToken) return;

    await mountQuotesView(currentUserUid);
    mounted = true;

    if (!quotesActive || token !== quotesMountToken) {
      // La sección se plegó o se reabrió durante el montaje: se
      // desmonta para no dejar listeners huérfanos (AC-D3-Q2).
      await unmountQuotesView();
      return;
    }
    quotesMounted = true;
  } catch (error) {
    if (mounted) {
      await unmountQuotesView();
    }
    console.warn(
      `No se pudo montar la sección de ${SECTION_LABELS.quotes}.`,
      error,
    );
  } finally {
    quotesMountPending = false;
  }
}

/**
 * Monta la vista de una sección de categoría.
 *
 * Un fallo de montaje no debe romper el shell: se avisa por consola
 * y la sección sigue oculta (con `#app-empty` a la vista).
 *
 * @param {SectionKind} kind Sección a montar.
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
    } else if (kind === "vinyls") {
      // REQ-APP-01: la vista de vinilos recibe el mismo proveedor del
      // perfil de artista que la vista de experiencias.
      void registerVinylsArtistProfileDataProvider();
      mountVinyls();
    } else if (kind === "wishlist") {
      mountWishlistView();
    } else if (kind === "experiences") {
      mountExperiencesView();
    } else {
      // La vista de frases se monta en su propia rama asíncrona
      // (`mountQuotesView`): no cabe en este despachador síncrono.
      throw new Error(`Sección desconocida: ${kind}.`);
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
 * @param {SectionKind} kind Sección a desmontar.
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
    } else if (kind === "vinyls") {
      unmountVinyls();
    } else if (kind === "wishlist") {
      unmountWishlistView();
    } else if (kind === "experiences") {
      unmountExperiencesView();
    } else {
      // La vista de frases se desmonta en su propia rama asíncrona
      // (`unmountQuotesView`): no cabe en este despachador síncrono.
      throw new Error(`Sección desconocida: ${kind}.`);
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
 * `mountGames` / `mountBooks` / `mountVinyls` / `mountWishlist` /
 * `mountExperiences`) y al ocultarse se desmonta (`unmountMovies` /
 * `unmountSeries` / `unmountGames` / `unmountBooks` / `unmountVinyls` /
 * `unmountWishlist` / `unmountExperiences`). Las vistas de lista de
 * deseos y de experiencias se cargan en diferido, así que su montaje
 * puede completarse después de abrir la sección (T-W08, T-E08).
 *
 * @param {SectionKind | null} kind Sección a mostrar; `null` pliega todas.
 * @returns {void}
 */
function setActiveSection(kind) {
  const moviesWanted = kind === "movies";
  const seriesWanted = kind === "series";
  const gamesWanted = kind === "games";
  const booksWanted = kind === "books";
  const vinylsWanted = kind === "vinyls";
  const wishlistWanted = kind === "wishlist";
  const experiencesWanted = kind === "experiences";
  const quotesWanted = kind === "quotes";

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

  // La vista de lista de deseos se carga en diferido: mientras su
  // módulo (`js/wishlist/wishlistView.js`, T-W08) no esté
  // disponible, la sección se abre igualmente con su esqueleto de
  // HTML y el montaje ocurre en cuanto el módulo llega (UI-W01,
  // AC-W14).
  if (wishlistWanted) {
    wishlistActive = true;
    if (!wishlistMounted) {
      if (wishlistView) {
        wishlistMounted = mountSection("wishlist");
      } else {
        void loadWishlistView().then((available) => {
          if (!available) {
            showWishlistNotice(
              "La lista de deseos todavía no está disponible.",
            );
            return;
          }
          if (!wishlistActive || wishlistMounted) return;
          wishlistMounted = mountSection("wishlist");
          if (wishlistMounted) showWishlistNotice("");
        });
      }
    }
  } else {
    wishlistActive = false;
    if (wishlistMounted) {
      unmountSection("wishlist");
      wishlistMounted = false;
    }
  }

  // La vista de experiencias se carga en diferido: mientras su módulo
  // (`js/experiences/experiencesView.js`, T-E08) no esté disponible, la
  // sección se abre igualmente con su esqueleto de HTML y el montaje
  // ocurre en cuanto el módulo llega (UI-E01, AC-E13).
  if (experiencesWanted) {
    experiencesActive = true;
    if (!experiencesMounted) {
      if (experiencesView) {
        experiencesMounted = mountSection("experiences");
      } else {
        void loadExperiencesView().then((available) => {
          if (!available) {
            showExperiencesNotice(
              "La sección de experiencias todavía no está disponible.",
            );
            return;
          }
          if (!experiencesActive || experiencesMounted) return;
          experiencesMounted = mountSection("experiences");
          if (experiencesMounted) showExperiencesNotice("");
        });
      }
    }
  } else {
    experiencesActive = false;
    if (experiencesMounted) {
      unmountSection("experiences");
      experiencesMounted = false;
    }
  }

  // La vista de frases se carga en diferido: mientras su módulo
  // (`quotesView.js`, T-Q10) no esté disponible, la sección se abre
  // igualmente con su esqueleto de HTML y el montaje ocurre en cuanto
  // el módulo llega (UI-Q09, NFR-Q02).
  //
  // El montaje es asíncrono (`mountSection(uid)`), así que va ligado a
  // la visibilidad con un token de activación: si la sección se
  // pliega o se reabre mientras el módulo se carga, el montaje que
  // llega tarde se descarta, se desmonta y no deja listeners
  // huérfanos (AC-D3-Q2).
  if (quotesWanted) {
    quotesActive = true;
    if (!quotesMounted) {
      // Cada activación invalida los montajes anteriores.
      quotesMountToken += 1;
      void ensureQuotesMounted(quotesMountToken);
    }
  } else {
    quotesActive = false;
    if (quotesMounted) {
      quotesMounted = false;
      void unmountQuotesView();
    }
  }

  // --- Visibilidad y `aria-expanded` ----------------------------
  // La sección solo queda visible si su vista está montada.
  const moviesShown = moviesWanted && moviesMounted;
  const seriesShown = seriesWanted && seriesMounted;
  const gamesShown = gamesWanted && gamesMounted;
  const booksShown = booksWanted && booksMounted;
  const vinylsShown = vinylsWanted && vinylsMounted;
  // La lista de deseos se muestra en cuanto se abre: su vista puede
  // cargarse en diferido (T-W08).
  const wishlistShown = wishlistWanted;
  // Las experiencias se muestran en cuanto se abren: su vista puede
  // cargarse en diferido (T-E08).
  const experiencesShown = experiencesWanted;
  // Las frases se muestran en cuanto se abren: su vista puede
  // cargarse en diferido (T-Q10).
  const quotesShown = quotesWanted;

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

  if (wishlistSection) wishlistSection.hidden = !wishlistShown;
  if (navWishlist) {
    navWishlist.setAttribute("aria-expanded", wishlistShown ? "true" : "false");
  }

  if (experiencesSection) experiencesSection.hidden = !experiencesShown;
  if (navExperiences) {
    navExperiences.setAttribute(
      "aria-expanded",
      experiencesShown ? "true" : "false",
    );
  }

  if (quotesSection) quotesSection.hidden = !quotesShown;
  if (navQuotes) {
    navQuotes.setAttribute("aria-expanded", quotesShown ? "true" : "false");
  }

  // UI-E02: el botón «Modo Ruleta» solo es visible mientras la sección
  // de experiencias está activa.
  if (experiencesRouletteOpen) {
    experiencesRouletteOpen.hidden = !experiencesShown;
  }

  // REQ-D3 (MOD): `#app-empty` se oculta mientras `#movies-section`,
  // `#series-section`, `#games-section`, `#books-section`,
  // `#vinyls-section`, `#wishlist-section`, `#experiences-section` o
  // `#quotes-section` estén visibles y vuelve al plegarlas. Su texto
  // no cambia.
  if (appEmpty) {
    appEmpty.hidden =
      moviesShown ||
      seriesShown ||
      gamesShown ||
      booksShown ||
      vinylsShown ||
      wishlistShown ||
      experiencesShown ||
      quotesShown;
  }
}

/**
 * Devuelve las secciones de categoría a su estado inicial (ocultas y
 * sin montar). Se usa al empezar o terminar una sesión para no dejar
 * suscripciones vivas ni una sección abierta de la sesión anterior.
 *
 * La sección de frases se desmonta en su rama de `setActiveSection`;
 * aquí se invalidan además su token y su cadena de montaje, de modo
 * que un montaje que llegue tarde de la sesión anterior se descarte
 * y no deje listeners huérfanos (AC-D3-Q2).
 *
 * @returns {void}
 */
function resetSections() {
  setActiveSection(null);
  quotesMountToken += 1;
  quotesMountPending = false;
  quotesMountTask = null;
}

// -------------------------------------------------------------
// Delegación de errores de imagen (ALG-L07)
// -------------------------------------------------------------

/**
 * Sustituye al atributo inline `onerror` que `index.html` ya no
 * lleva (SEC-L05, REQ-L05): cuando una imagen falla, se marca con
 * `data-missing="true"` y las hojas de estilo muestran su marcador
 * de posición (por ejemplo, la portada rota de un vinilo).
 *
 * El evento `error` de `IMG` no se propaga, así que el listener se
 * registra en fase de captura sobre `document` (ALG-L07).
 *
 * @returns {void}
 */
function registerImageErrorFallback() {
  if (typeof document.addEventListener !== "function") return;

  document.addEventListener(
    "error",
    (event) => {
      const target = event.target;
      if (target && target.tagName === "IMG" && target.dataset) {
        target.dataset.missing = "true";
      }
    },
    true
  );
}

registerImageErrorFallback();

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

// «Lista de deseos»: alterna la visibilidad de `#wishlist-section`
// de forma excluyente con `#movies-section`, `#series-section`,
// `#games-section`, `#books-section` y `#vinyls-section` (UI-W01,
// REQ-W10, REQ-D2 MOD, REQ-D3 MOD, AC-W14).
navWishlist?.addEventListener("click", () => {
  const isHidden = wishlistSection ? wishlistSection.hidden : !wishlistActive;
  setActiveSection(isHidden ? "wishlist" : null);
});

// «Experiencias»: alterna la visibilidad de `#experiences-section` de
// forma excluyente con `#movies-section`, `#series-section`,
// `#games-section`, `#books-section`, `#vinyls-section` y
// `#wishlist-section` (UI-E01, REQ-E09, REQ-D2 MOD, REQ-D3 MOD,
// AC-E13).
navExperiences?.addEventListener("click", () => {
  const isHidden = experiencesSection
    ? experiencesSection.hidden
    : !experiencesActive;
  setActiveSection(isHidden ? "experiences" : null);
});

// «Frases»: alterna la visibilidad de `#quotes-section` de forma
// excluyente con `#movies-section`, `#series-section`,
// `#games-section`, `#books-section`, `#vinyls-section`,
// `#wishlist-section` y `#experiences-section` (UI-Q09, REQ-D2 MOD,
// REQ-D3 MOD, AC-D2-Q2, AC-D3-Q2).
navQuotes?.addEventListener("click", () => {
  const isHidden = quotesSection ? quotesSection.hidden : !quotesActive;
  setActiveSection(isHidden ? "quotes" : null);
});

// -------------------------------------------------------------
// Observador de sesión
// -------------------------------------------------------------

watchAuthState(async (user) => {
  if (!user) {
    // Al cerrar la sesión se desmontan las secciones de categoría:
    // sus suscripciones a Firestore dejan de vivir.
    currentUserUid = "";
    resetSections();
    show(deniedAccess ? "denied" : "login");
    return;
  }

  // Gate asíncrono y *fail-closed* (REQ-L02, REQ-A2 MOD, REQ-A3 MOD,
  // ALG-L06): la decisión `allowed|denied` se toma contra Firestore
  // con `checkEmailAllowed`. Mientras la consulta está en curso la
  // vista sigue siendo `loading`; cualquier rechazo (red,
  // `permission-denied`), la ausencia de correo o un
  // `emailVerified !== true` terminan en `denied` (AC-L06).
  const allowed = await checkEmailAllowed(user.email, user.emailVerified);

  if (!allowed) {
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
  // El `uid` de la sesión se lo pasa el shell a la vista de frases al
  // montarla (`mountSection(uid)`, UI-Q09). Se toma del observador de
  // sesión para no añadir un import estático más de `./firebase.js`.
  currentUserUid = typeof user.uid === "string" ? user.uid : "";
  // Cada sesión empieza con el estado vacío y las secciones de
  // categoría plegadas.
  resetSections();
  // El botón de administración solo se muestra si el correo de la
  // sesión es el del administrador principal (UI-L01, D-L08).
  initAdminView(user.email);
  // Las vistas de lista de deseos y de experiencias se cargan en
  // diferido: se adelanta la carga al iniciar la sesión para que la
  // primera pulsación las encuentre listas. Si sus módulos todavía no
  // existen (T-W08, T-E08), el fallo se ignora sin romper el shell ni
  // la consola (AC-W14, AC-E13).
  void loadWishlistView();
  void loadExperiencesView();
  renderAllowed(user);
  show("allowed");
});
