// Firebase web-app configuration (public identifiers, not secrets — same posture
// as the committed google-services.json, see .gitignore's note).
//
// The placeholders below fully support emulator development and e2e: the emulator
// suite never validates them. A real deploy needs the real values from
// Firebase console → Project settings → Your apps → **add a Web app** (none exists
// yet — frontend/PLAN.md §10's needs-a-human list).
export const firebaseConfig = {
  apiKey: 'fake-api-key',
  authDomain: 'narrated-night-sky.firebaseapp.com',
  projectId: 'narrated-night-sky',
  appId: 'fake-app-id',
};
