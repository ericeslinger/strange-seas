import { InjectionToken, Provider, inject, isDevMode } from '@angular/core';
import { FirebaseApp, initializeApp } from 'firebase/app';
import { Auth, connectAuthEmulator, getAuth } from 'firebase/auth';
import { Firestore, connectFirestoreEmulator, getFirestore } from 'firebase/firestore';
import { Functions, connectFunctionsEmulator, getFunctions } from 'firebase/functions';
import { FirebaseStorage, connectStorageEmulator, getStorage } from 'firebase/storage';

import { EMULATOR_PORTS } from './emulator-ports';

export const FIREBASE_APP = new InjectionToken<FirebaseApp>('FIREBASE_APP');
export const FIREBASE_AUTH = new InjectionToken<Auth>('FIREBASE_AUTH');
export const FIREBASE_FUNCTIONS = new InjectionToken<Functions>('FIREBASE_FUNCTIONS');
export const FIREBASE_FIRESTORE = new InjectionToken<Firestore>('FIREBASE_FIRESTORE');
export const FIREBASE_STORAGE = new InjectionToken<FirebaseStorage>('FIREBASE_STORAGE');

// In dev builds, point every SDK at the local emulator suite (ports from
// firebase.json). The config comes from main.ts — Hosting's reserved URL in
// prod, the committed placeholders in dev.
export function provideFirebase(firebaseConfig: Record<string, string>): Provider[] {
  return [
    { provide: FIREBASE_APP, useFactory: () => initializeApp(firebaseConfig) },
    {
      provide: FIREBASE_AUTH,
      useFactory: () => {
        const auth = getAuth(inject(FIREBASE_APP));
        if (isDevMode()) {
          connectAuthEmulator(auth, `http://localhost:${EMULATOR_PORTS.auth}`);
        }
        return auth;
      },
    },
    {
      provide: FIREBASE_FUNCTIONS,
      useFactory: () => {
        const functions = getFunctions(inject(FIREBASE_APP), 'us-central1');
        if (isDevMode()) {
          connectFunctionsEmulator(functions, 'localhost', EMULATOR_PORTS.functions);
        }
        return functions;
      },
    },
    {
      provide: FIREBASE_FIRESTORE,
      useFactory: () => {
        const firestore = getFirestore(inject(FIREBASE_APP));
        if (isDevMode()) {
          connectFirestoreEmulator(firestore, 'localhost', EMULATOR_PORTS.firestore);
        }
        return firestore;
      },
    },
    {
      provide: FIREBASE_STORAGE,
      useFactory: () => {
        const storage = getStorage(inject(FIREBASE_APP));
        if (isDevMode()) {
          connectStorageEmulator(storage, 'localhost', EMULATOR_PORTS.storage);
        }
        return storage;
      },
    },
  ];
}
