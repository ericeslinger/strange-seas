import { Injectable, inject } from '@angular/core';
import { httpsCallable } from 'firebase/functions';

import { OkResponse, SetAdminGrantRequest } from '@nightsky/schema';

import { FIREBASE_FUNCTIONS } from './firebase.providers';

/**
 * The typed door to @nightsky/admin-functions. Every write the console makes
 * goes through here; request and response types come from the schema package,
 * never redeclared (PLAN §4).
 */
@Injectable({ providedIn: 'root' })
export class BackendService {
  private readonly functions = inject(FIREBASE_FUNCTIONS);

  private call<Req, Res>(name: string) {
    const callable = httpsCallable<Req, Res>(this.functions, name);
    return async (data: Req): Promise<Res> => (await callable(data)).data;
  }

  readonly setAdminGrant = this.call<SetAdminGrantRequest, OkResponse>('setAdminGrant');
}
