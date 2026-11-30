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

// Public URL of the unified Cloudflare Worker (cloudflare/proxy). It keeps
// the Steam, IGDB and Discogs secrets server-side and forwards the browser
// requests, so none of those secrets is exposed in this SPA.
// IMPORTANT: replace this value with the EXACT URL printed by
// `wrangler deploy` for cloudflare/proxy. Until that Worker is deployed,
// this points to the existing Steam Worker to preserve current behavior.
// With no value (""), Discogs is treated as unconfigured (falls back to
// MusicBrainz) and the Steam integration stays unavailable.
export const PROXY_URL = "https://personal-tracker-proxy.joserralp.workers.dev";

// Discogs token rotation (SEC-PX07, AC-PX26, REQ-PX11): the legacy Discogs
// token that was committed to this file in e57a2f9 is considered compromised
// (it was published on GitHub). Revoke/rotate it in Discogs BEFORE deploying
// this client change; the new value must live only as a Worker secret, set via
// `wrangler secret put DISCOGS_TOKEN`. History rewrite (BFG/filter-repo) is
// optional: if it is skipped, rotation is the accepted mitigation. Never print
// or hint at the old token value.

// Deprecated compatibility alias. gamesApiClient still reads STEAM_PROXY_URL;
// do not add new uses, import PROXY_URL instead.
export const STEAM_PROXY_URL = PROXY_URL;
