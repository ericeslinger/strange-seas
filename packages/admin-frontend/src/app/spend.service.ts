import { Injectable, inject, signal } from '@angular/core';
import { collectionGroup, doc, onSnapshot } from 'firebase/firestore';

import { ConfigLimits } from '@nightsky/schema';

import { FIREBASE_FIRESTORE } from './firebase.providers';

export interface MonthRow {
  uid: string;
  month: string;
  characters: number;
  requests: number;
  estimatedCostUsd: number;
  scriptsTouched: string[];
}

export interface DayRow {
  uid: string;
  day: string;
  /** 'usage' = the phone app's synthesis; 'adminUsage' = auditions. */
  source: 'usage' | 'adminUsage';
  characters: number;
  requests: number;
}

/**
 * Live spend data (PLAN §8/M10): collection-group listeners over months and
 * days — one 'days' listener covers both usage/ (synthesis) and adminUsage/
 * (auditions), split by path.
 */
@Injectable({ providedIn: 'root' })
export class SpendService {
  private readonly db = inject(FIREBASE_FIRESTORE);

  readonly months = signal<MonthRow[]>([]);
  readonly days = signal<DayRow[]>([]);
  readonly limits = signal<ConfigLimits | null>(null);
  readonly loading = signal(true);

  private subscribed = false;

  subscribe(): void {
    if (this.subscribed) return;
    this.subscribed = true;

    onSnapshot(collectionGroup(this.db, 'months'), (snapshot) => {
      this.months.set(
        snapshot.docs
          .filter((d) => d.ref.path.startsWith('usage/'))
          .map((d) => {
            const data = d.data();
            return {
              uid: d.ref.parent.parent!.id,
              month: d.id,
              characters: data['characters'] ?? 0,
              requests: data['requests'] ?? 0,
              estimatedCostUsd: data['estimatedCostUsd'] ?? 0,
              scriptsTouched: data['scriptsTouched'] ?? [],
            };
          }),
      );
      this.loading.set(false);
    });

    onSnapshot(collectionGroup(this.db, 'days'), (snapshot) => {
      this.days.set(
        snapshot.docs
          .filter(
            (d) => d.ref.path.startsWith('usage/') || d.ref.path.startsWith('adminUsage/'),
          )
          .map((d) => {
            const data = d.data();
            return {
              uid: d.ref.parent.parent!.id,
              day: d.id,
              source: d.ref.path.startsWith('adminUsage/') ? 'adminUsage' as const : 'usage' as const,
              characters: data['characters'] ?? data['auditionCharacters'] ?? 0,
              requests: data['requests'] ?? 0,
            };
          }),
      );
    });

    onSnapshot(doc(this.db, 'config', 'limits'), (snapshot) => {
      this.limits.set(snapshot.exists() ? (snapshot.data() as ConfigLimits) : null);
    });
  }
}
