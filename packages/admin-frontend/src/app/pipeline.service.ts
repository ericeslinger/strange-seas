import { Injectable, inject } from '@angular/core';
import { doc, getDoc } from 'firebase/firestore';

import { PipelineSpec, ScriptgenDefaults } from '@nightsky/schema';

import { FIREBASE_FIRESTORE } from './firebase.providers';

/** Reads config/scriptPipeline (M16). Null means no saved spec — use the default. */
@Injectable({ providedIn: 'root' })
export class PipelineService {
  private readonly db = inject(FIREBASE_FIRESTORE);

  async load(): Promise<PipelineSpec | null> {
    const snapshot = await getDoc(doc(this.db, 'config', 'scriptPipeline'));
    const parsed = PipelineSpec.safeParse(snapshot.data());
    return parsed.success ? parsed.data : null;
  }

  /** config/scriptgen (M17) — what "accept defaults" means. Null: not set yet. */
  async loadDefaults(): Promise<ScriptgenDefaults | null> {
    const snapshot = await getDoc(doc(this.db, 'config', 'scriptgen'));
    const parsed = ScriptgenDefaults.safeParse(snapshot.data());
    return parsed.success ? parsed.data : null;
  }
}
