// =============================================================
// CONFIGURATION — fill these values with your own.
// None of these values is "secret" in the traditional sense:
// the real protection of your data comes from the Firestore security
// rules (see firestore.rules) and the login flow, not from
// these keys being hidden. Still, see the README
// for restricting the Google Books key by domain.
// =============================================================

// Deployment/cache version. It is incremented by scripts/bump-version.sh
// and used to version asset URLs (?v=...) so that
// each deploy invalidates the caches of the service worker and the browser.
export const APP_VERSION = '20261105';

// Configuration of your Firebase project
// (Firebase console → Project settings → Your apps → SDK)
export const firebaseConfig = {
  apiKey: "AIzaSyA7Hp6Udu07Eh83Ti4Od5zHWqrV73X_0Yg",
  authDomain: "personal-tracker-e0783.firebaseapp.com",
  projectId: "personal-tracker-e0783",
  storageBucket: "personal-tracker-e0783.firebasestorage.app",
  messagingSenderId: "504174599040",
  appId: "1:504174599040:web:6c8a0e32ae7d768fd1ff65",
  measurementId: "G-HWP0MH3ZF9"
};


  // The list of who can log in lives in TWO synced places (spec 001):
  // js/allowed-emails.js (web access gate) and isAllowedUser() in
  // firestore.rules (server-side data protection). Edit both together.

  // TMDB API key (free, non-commercial)
// Get it at https://www.themoviedb.org/settings/api
export const TMDB_API_KEY = "f23a198de513705e5970b196de181edb";

// RAWG API key (free, non-commercial) for game search, catalog and details.
// Get it at https://rawg.io/apidocs, and restrict it by HTTP referrer to
// your GitHub Pages domain from Google Cloud Console → Credentials.
// With no value (""), exploration degrades to NO_API_KEY and stays disabled,
// while Steam sync and manual entry keep working.
export const RAWG_API_KEY = "91fe3e3720524e4c873839065722c917";

// Google Books API key (optional). Get it from
// Google Cloud Console → Credentials, and restrict it by HTTP referrer
// to your GitHub Pages domain.
// With no value (""), Google Books enrichment is disabled (NO_API_KEY),
// no request is sent to googleapis.com, an informative warning is shown,
// and the catalog stays fully functional with Open Library + manual entry.
export const GOOGLE_BOOKS_API_KEY = "AIzaSyBdJP-4nKDkmJ2EGhngtXgqeaXAAMtZPi0";

// Discogs personal access token (optional). Get it from
// Discogs → Settings → Developer → Personal access tokens.
// With no value (""), isDiscogsConfigured() is false, 0 requests are made
// to api.discogs.com, and the catalog stays fully functional via
// MusicBrainz (plus manual entry).
export const DISCOGS_TOKEN = "ROFeYbmZCFWykaHwJVEowjvHgIEGBNdTfoFBLUdX";

// Public URL of your Cloudflare Worker, IGDB (Twitch) proxy.
// IGDB has no CORS and its Client Secret cannot be exposed in an SPA:
// the Worker keeps the secrets and forwards the requests to IGDB.
// IMPORTANT: put here the EXACT URL printed by `wrangler deploy`
// (format https://igdb-proxy.<your-subdomain>.workers.dev). If you set
// a URL that doesn't exist, the videogame search will fail.
// Deploy the Worker and configure the secrets following
// cloudflare/igdb-proxy/README.md, and put its URL here.
// With no value (""), the videogame search shows a clear warning
// («Falta IGDB_PROXY_URL…») and the rest of the app works the same.
export const IGDB_PROXY_URL = "https://igdb-proxy.gonzalojh596.workers.dev";

// Public URL of the Steam proxy (Cloudflare Worker; see
// cloudflare/steam-proxy/README.md). The Steam API secret
// is not exposed on the web: the Worker keeps it. If it is empty (""),
// the Settings card warns and the integration is unavailable.
export const STEAM_PROXY_URL = "https://steam-proxy.joserralp.workers.dev";
