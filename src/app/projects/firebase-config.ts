/**
 * The Firebase project the app keeps signed-in users' projects in (the one
 * that hosts it). None of this is secret: what a user may read and write is
 * set by the database's rules (`database.rules.json`).
 */
export const FIREBASE_CONFIG = {
  apiKey: 'AIzaSyAi3UUlTo83G8ex4bPEyAcOrY7Q-X7ntgc',
  authDomain: 'cnc-utils.firebaseapp.com',
  databaseURL:
    'https://cnc-utils-default-rtdb.europe-west1.firebasedatabase.app',
  projectId: 'cnc-utils',
};

/**
 * The reCAPTCHA Enterprise site key App Check uses (Firebase console → App
 * Check → the web app), so only this app — not a script with a user's
 * token — can use the database. Empty: App Check isn't used. Once it's
 * set and deployed, turn on enforcement for the Realtime Database there.
 */
export const APP_CHECK_SITE_KEY = '';
