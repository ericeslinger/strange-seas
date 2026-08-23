import { Injectable, inject, signal } from '@angular/core';
import { collection, limit, onSnapshot, orderBy, query } from 'firebase/firestore';

import { FIREBASE_FIRESTORE } from './firebase.providers';

export interface TtsFallbackRow {
  id: string;
  scriptId: string;
  objectId: string | null;
  voice: string;
  style: string;
  refusedModel: string;
  renderedModel: string;
  count: number;
  lastAt: string;
}

/**
 * Renders 3.1 refused (`ttsFallbacks/`, written by the app's `synthesize` — PLAN §3.21).
 *
 * No time window, unlike the audition history: a refusal is a wording to fix rather than a
 * receipt to age out, and it should stay on the page until the words change. The row count is
 * bounded instead, because the list is a worklist and a hundred of them is already a message.
 */
@Injectable({ providedIn: 'root' })
export class TtsFallbacksService {
  private readonly db = inject(FIREBASE_FIRESTORE);

  readonly rows = signal<TtsFallbackRow[]>([]);
  readonly error = signal<string | null>(null);

  private subscribed = false;

  subscribe(): void {
    if (this.subscribed) return;
    this.subscribed = true;
    onSnapshot(
      query(collection(this.db, 'ttsFallbacks'), orderBy('lastAt', 'desc'), limit(100)),
      (snapshot) => {
        this.rows.set(
          snapshot.docs.map((doc) => ({ ...(doc.data() as Omit<TtsFallbackRow, 'id'>), id: doc.id })),
        );
        this.error.set(null);
      },
      (err) => this.error.set(err.message),
    );
  }
}
