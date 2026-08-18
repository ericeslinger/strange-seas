// Firebase web-app configuration for DEV/E2E ONLY (public identifiers, not
// secrets — same posture as the committed google-services.json).
//
// The placeholders below fully support emulator development and e2e: the
// emulator suite never validates them. In production the app is served from
// Firebase Hosting, whose reserved URL /__/firebase/init.json provides the real
// config — main.ts fetches it before bootstrap, so nothing real is committed
// here and nothing needs pasting after a console change.
export const firebaseConfig = {
  apiKey: 'fake-api-key',
  authDomain: 'narrated-night-sky.firebaseapp.com',
  projectId: 'narrated-night-sky',
  appId: 'fake-app-id',
};
