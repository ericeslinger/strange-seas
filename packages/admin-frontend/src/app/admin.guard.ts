import { inject } from '@angular/core';
import { toObservable } from '@angular/core/rxjs-interop';
import { CanActivateFn, Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { filter } from 'rxjs/operators';

import { SessionService } from './session.service';

/**
 * Routes a non-admin to a polite screen instead of a broken page. This is the
 * third layer in PLAN §7 and the only one that is NOT security: the rules and
 * the callable guards hold whether or not this runs.
 */
export const adminGuard: CanActivateFn = async () => {
  const session = inject(SessionService);
  const router = inject(Router);

  const state = await firstValueFrom(
    toObservable(session.state).pipe(filter((s) => s !== 'resolving')),
  );
  if (state === 'admin') return true;
  return router.createUrlTree([state === 'signed-out' ? '/sign-in' : '/locked']);
};
