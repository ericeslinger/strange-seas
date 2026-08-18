import { isDevMode } from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';

import { App } from './app/app';
import { appConfig } from './app/app.config';
import { firebaseConfig } from './app/firebase.config';

/**
 * Dev/e2e builds use the committed placeholders (the emulators never validate
 * them). Production is served from Firebase Hosting, whose reserved URL
 * provides the site's real web config — fetched before bootstrap so no real
 * identifiers live in the repo. If the fetch fails we fall back to the
 * placeholders, which makes the failure loud (auth errors) rather than silent.
 */
async function resolveFirebaseConfig(): Promise<Record<string, string>> {
  if (isDevMode()) return firebaseConfig;
  try {
    const response = await fetch('/__/firebase/init.json');
    if (response.ok) return (await response.json()) as Record<string, string>;
  } catch {
    // fall through to placeholders
  }
  console.error('Could not load /__/firebase/init.json — using placeholder config.');
  return firebaseConfig;
}

resolveFirebaseConfig()
  .then((config) => bootstrapApplication(App, appConfig(config)))
  .catch((err) => console.error(err));
