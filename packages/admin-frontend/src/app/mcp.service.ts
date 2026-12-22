import { Injectable, inject, signal } from '@angular/core';
import { collection, limit, onSnapshot, orderBy, query } from 'firebase/firestore';

import { OAuthGrantDoc, RenderJobDoc, TtsRenderDoc } from '@nightsky/schema';

import { FIREBASE_FIRESTORE } from './firebase.providers';

export interface RenderJobRow extends RenderJobDoc {
  id: string;
}

/**
 * Live admin-read subscriptions for connected MCP OAuth grants, cached TTS
 * renders, and async batch pre-render jobs.
 */
@Injectable({ providedIn: 'root' })
export class McpService {
  private readonly db = inject(FIREBASE_FIRESTORE);

  readonly grants = signal<OAuthGrantDoc[]>([]);
  readonly renders = signal<TtsRenderDoc[]>([]);
  readonly jobs = signal<RenderJobRow[]>([]);
  readonly loading = signal(true);

  private subscribed = false;

  subscribe(): void {
    if (this.subscribed) return;
    this.subscribed = true;

    let ready = 0;
    const markReady = () => {
      ready++;
      if (ready >= 3) this.loading.set(false);
    };

    onSnapshot(
      query(collection(this.db, 'oauthGrants'), orderBy('createdAt', 'desc'), limit(50)),
      (snapshot) => {
        this.grants.set(
          snapshot.docs.map((doc) => ({ ...(doc.data() as OAuthGrantDoc), id: doc.id })),
        );
        markReady();
      },
    );

    onSnapshot(collection(this.db, 'ttsRenders'), (snapshot) => {
      this.renders.set(snapshot.docs.map((doc) => doc.data() as TtsRenderDoc));
      markReady();
    });

    onSnapshot(
      query(collection(this.db, 'renderJobs'), orderBy('createdAt', 'desc'), limit(20)),
      (snapshot) => {
        this.jobs.set(
          snapshot.docs.map((doc) => ({ id: doc.id, ...(doc.data() as RenderJobDoc) })),
        );
        markReady();
      },
    );
  }
}
