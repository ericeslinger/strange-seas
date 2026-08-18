import { Injectable, inject, signal } from '@angular/core';
import { collection, limit, onSnapshot, orderBy, query } from 'firebase/firestore';

import { AgentRun } from '@nightsky/schema';

import { FIREBASE_FIRESTORE } from './firebase.providers';

export interface RunRow extends AgentRun {
  id: string;
}

/** Live agent runs, newest first (PLAN §8/M11): the console watches the worker work. */
@Injectable({ providedIn: 'root' })
export class RunsService {
  private readonly db = inject(FIREBASE_FIRESTORE);

  readonly runs = signal<RunRow[]>([]);
  readonly loading = signal(true);

  private subscribed = false;

  subscribe(): void {
    if (this.subscribed) return;
    this.subscribed = true;
    onSnapshot(
      query(collection(this.db, 'agentRuns'), orderBy('createdAt', 'desc'), limit(25)),
      (snapshot) => {
        this.runs.set(
          snapshot.docs.map((doc) => ({ ...(doc.data() as AgentRun), id: doc.id })),
        );
        this.loading.set(false);
      },
    );
  }
}
