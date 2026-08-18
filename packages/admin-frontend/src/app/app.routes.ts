import { Routes } from '@angular/router';

import { adminGuard } from './admin.guard';
import { LockedPage } from './locked.page';
import { ScriptsPage } from './scripts.page';
import { SignInPage } from './sign-in.page';

export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'scripts' },
  { path: 'sign-in', component: SignInPage },
  { path: 'locked', component: LockedPage },
  { path: 'scripts', component: ScriptsPage, canActivate: [adminGuard] },
  { path: '**', redirectTo: 'scripts' },
];
