import { provideHttpClient, withFetch } from '@angular/common/http';
import { ApplicationConfig, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideRouter, withComponentInputBinding } from '@angular/router';

import { routes } from './app.routes';
import { provideFirebase } from './firebase.providers';

/** A function, not a constant: main.ts resolves the Firebase config (Hosting's
 *  reserved URL in prod, committed placeholders in dev) before bootstrapping. */
export function appConfig(firebaseConfig: Record<string, string>): ApplicationConfig {
  return {
    providers: [
      provideBrowserGlobalErrorListeners(),
      provideRouter(routes, withComponentInputBinding()),
      provideHttpClient(withFetch()),
      provideFirebase(firebaseConfig),
    ],
  };
}
