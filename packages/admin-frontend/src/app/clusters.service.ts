import { Injectable, Signal, inject, signal } from '@angular/core';
import { collection, onSnapshot, orderBy, query } from 'firebase/firestore';

import { VoiceCluster, VoiceClusterHistoryEntry } from '@nightsky/schema';

import { FIREBASE_FIRESTORE } from './firebase.providers';

/** Live voice clusters, read directly under the admin claim (PLAN §3). */
@Injectable({ providedIn: 'root' })
export class ClustersService {
  private readonly db = inject(FIREBASE_FIRESTORE);

  readonly clusters = signal<VoiceCluster[]>([]);
  readonly loading = signal(true);

  private subscribed = false;

  subscribe(): void {
    if (this.subscribed) return;
    this.subscribed = true;
    onSnapshot(collection(this.db, 'voiceClusters'), (snapshot) => {
      this.clusters.set(snapshot.docs.map((doc) => doc.data() as VoiceCluster));
      this.loading.set(false);
    });
  }

  /** History of one cluster, newest first. Caller owns the lifetime. */
  watchHistory(clusterId: string): {
    history: Signal<VoiceClusterHistoryEntry[]>;
    stop: () => void;
  } {
    const history = signal<VoiceClusterHistoryEntry[]>([]);
    const stop = onSnapshot(
      query(
        collection(this.db, 'voiceClusters', clusterId, 'history'),
        orderBy('replacedAt', 'desc'),
      ),
      (snapshot) => {
        history.set(snapshot.docs.map((doc) => doc.data() as VoiceClusterHistoryEntry));
      },
    );
    return { history: history.asReadonly(), stop };
  }
}
