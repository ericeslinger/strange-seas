import { Injectable, Signal, inject, signal } from '@angular/core';
import { collection, onSnapshot, orderBy, query } from 'firebase/firestore';

import { FIREBASE_FIRESTORE } from './firebase.providers';

/**
 * A script row as the console lists it. Deliberately tolerant: until the M5
 * migration runs, production head docs carry only the app-facing fields, so
 * everything console-facing is optional here rather than zod-strict.
 */
export interface ScriptRow {
  id: string;
  objectId?: string;
  mode?: string;
  kind?: string;
  variant?: string;
  tags?: string[];
  lang?: string;
  enabled?: boolean;
  revision?: number;
  title?: string;
  text?: string;
  publishedVersionId?: string | null;
  draftVersionId?: string | null;
  latestVersion?: number;
  updatedAt?: string;
  updatedBy?: string;
}

export interface VersionRow {
  id: string;
  text: string;
  version: number;
  prevVersionId: string | null;
  nextVersionId: string | null;
  authorKind: 'human' | 'agent';
  agentRunId?: string;
  model?: string;
  createdAt: string;
  createdBy: string;
  notes?: string;
}

/**
 * Live reads of the corpus, straight from Firestore (PLAN §3: reads direct,
 * writes through callables). The rules admit these reads on the admin claim;
 * a non-admin subscribing here gets a permission error, not data.
 */
@Injectable({ providedIn: 'root' })
export class CorpusService {
  private readonly db = inject(FIREBASE_FIRESTORE);

  readonly scripts = signal<ScriptRow[]>([]);
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);

  private subscribed = false;

  /** Idempotent — the first admin page to render starts the listener. */
  subscribe(): void {
    if (this.subscribed) return;
    this.subscribed = true;
    onSnapshot(
      collection(this.db, 'scripts'),
      (snapshot) => {
        const rows = snapshot.docs
          .map((doc) => ({ ...(doc.data() as Omit<ScriptRow, 'id'>), id: doc.id }))
          .sort((a, b) => a.id.localeCompare(b.id));
        this.scripts.set(rows);
        this.loading.set(false);
        this.error.set(null);
      },
      (err) => {
        this.loading.set(false);
        this.error.set(err.message);
      },
    );
  }

  /**
   * Live versions of one script, newest first. The caller owns the lifetime:
   * call `stop()` on destroy (pages wire it to DestroyRef).
   */
  watchVersions(scriptId: string): { versions: Signal<VersionRow[]>; stop: () => void } {
    const versions = signal<VersionRow[]>([]);
    const stop = onSnapshot(
      query(
        collection(this.db, 'scripts', scriptId, 'versions'),
        orderBy('version', 'desc'),
      ),
      (snapshot) => {
        versions.set(
          snapshot.docs.map((doc) => ({ ...(doc.data() as Omit<VersionRow, 'id'>), id: doc.id })),
        );
      },
    );
    return { versions: versions.asReadonly(), stop };
  }
}
