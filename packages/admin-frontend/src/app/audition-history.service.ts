import { Injectable, inject, signal } from '@angular/core';
import { collection, limit, onSnapshot, orderBy, query, where } from 'firebase/firestore';

import { AuditionHistoryEntry } from '@nightsky/schema';

import { FIREBASE_FIRESTORE } from './firebase.providers';

export interface AuditionHistoryRow extends AuditionHistoryEntry {
  id: string;
}

/** How far back the page reaches — matched to the 30-day Storage lifecycle on previews/. */
export const HISTORY_DAYS = 30;

/**
 * The last month of auditions (auditionHistory/, written by previewSynthesis).
 * Reads direct like every other list — admin rules gate it. The window is a
 * where-clause rather than a delete job: rows older than the Storage
 * lifecycle simply stop being listed, and Firestore keeps the cheap paper
 * trail.
 */
@Injectable({ providedIn: 'root' })
export class AuditionHistoryService {
  private readonly db = inject(FIREBASE_FIRESTORE);

  readonly entries = signal<AuditionHistoryRow[]>([]);
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);

  private subscribed = false;

  subscribe(): void {
    if (this.subscribed) return;
    this.subscribed = true;
    const cutoff = new Date(Date.now() - HISTORY_DAYS * 24 * 60 * 60 * 1000).toISOString();
    onSnapshot(
      query(
        collection(this.db, 'auditionHistory'),
        where('createdAt', '>=', cutoff),
        orderBy('createdAt', 'desc'),
        limit(200),
      ),
      (snapshot) => {
        this.entries.set(
          snapshot.docs.map((doc) => ({ ...(doc.data() as AuditionHistoryEntry), id: doc.id })),
        );
        this.loading.set(false);
        this.error.set(null);
      },
      (err) => {
        this.loading.set(false);
        this.error.set(err.message);
      },
    );
  }
}
