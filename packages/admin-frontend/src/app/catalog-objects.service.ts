import { Injectable, computed, inject, signal } from '@angular/core';
import { collection, onSnapshot } from 'firebase/firestore';

import { FIREBASE_FIRESTORE } from './firebase.providers';

/**
 * A catalog object as the console lists it (PLAN §1 N7). Deliberately a loose
 * interface rather than `catalogObjectSchema.parse`: live docs may carry a
 * `curated` block the schema does not describe (the importer preserves it on
 * merge), and a read-only surface should render what is there, not strip it.
 */
export interface CatalogObjectRow {
  id: string;
  displayName?: string;
  kind?: string;
  raHours?: number; // kept exposed: N11's "find nearby" reads these
  decDegrees?: number;
  magnitude?: number;
  patternMagnitude?: number;
  spanDegrees?: number;
  constellation?: string | null;
  objectType?: string;
  washesOutUnderMoon?: boolean;
  appeal?: number;
  priority?: number;
  /** Scriptwriting-spend rank, 1..6 (fame × hemisphere) — see catalogObjectSchema. */
  tier?: number;
  aliases?: string[];
  members?: string[];
  memberCount?: number;
  prominence?: number;
  note?: string;
  catalog?: Record<string, string | number | null>;
  source?: string;
  curated?: Record<string, unknown>;
}

/**
 * Live reads of `catalogObjects/` — the 688-object scriptwriting backlog
 * (tools/catalog/), distinct from the engine's static 55-object CATALOG.
 * Same shape as CorpusService: reads direct, admin rules gate them.
 */
@Injectable({ providedIn: 'root' })
export class CatalogObjectsService {
  private readonly db = inject(FIREBASE_FIRESTORE);

  readonly objects = signal<CatalogObjectRow[]>([]);
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);

  readonly byId = computed(() => new Map(this.objects().map((o) => [o.id, o])));

  private subscribed = false;

  /** Idempotent — the first page that needs the catalog starts the listener. */
  subscribe(): void {
    if (this.subscribed) return;
    this.subscribed = true;
    onSnapshot(
      collection(this.db, 'catalogObjects'),
      (snapshot) => {
        const rows = snapshot.docs
          .map((doc) => ({ ...(doc.data() as Omit<CatalogObjectRow, 'id'>), id: doc.id }))
          .sort((a, b) => a.id.localeCompare(b.id));
        this.objects.set(rows);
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
