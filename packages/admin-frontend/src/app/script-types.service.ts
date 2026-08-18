import { Injectable, computed, inject, signal } from '@angular/core';
import { collection, onSnapshot, orderBy, query } from 'firebase/firestore';

import { ScriptTypeDoc } from '@nightsky/schema';

import { FIREBASE_FIRESTORE } from './firebase.providers';

/**
 * The live script-type registry (M15, decision 15), read directly under the
 * admin claim like every other list. The set is open — the console grows it —
 * so nothing in the frontend may hardcode type ids.
 */
@Injectable({ providedIn: 'root' })
export class ScriptTypesService {
  private readonly db = inject(FIREBASE_FIRESTORE);

  readonly types = signal<ScriptTypeDoc[]>([]);
  readonly loading = signal(true);

  /** What dropdowns and batches use: disabled types keep their scripts, not their slot. */
  readonly enabledTypes = computed(() => this.types().filter((t) => t.enabled));

  private subscribed = false;

  subscribe(): void {
    if (this.subscribed) return;
    this.subscribed = true;
    onSnapshot(query(collection(this.db, 'scriptTypes'), orderBy('sortOrder')), (snapshot) => {
      this.types.set(snapshot.docs.map((doc) => doc.data() as ScriptTypeDoc));
      this.loading.set(false);
    });
  }
}
