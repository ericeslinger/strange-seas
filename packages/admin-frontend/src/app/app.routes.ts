import { Routes } from '@angular/router';

import { adminGuard } from './admin.guard';
import { AuditionPage } from './audition.page';
import { ClustersPage } from './clusters.page';
import { HealthPage } from './health.page';
import { ReviewPage } from './review.page';
import { LabPage } from './lab.page';
import { LockedPage } from './locked.page';
import { McpPage } from './mcp.page';
import { NewScriptPage } from './new-script.page';
import { OAuthAuthorizePage } from './oauth-authorize.page';
import { ObjectDetailPage } from './object-detail.page';
import { ObjectsPage } from './objects.page';
import { PipelinePage } from './pipeline.page';
import { ScriptEditorPage } from './script-editor.page';
import { ScriptsPage } from './scripts.page';
import { SignInPage } from './sign-in.page';
import { SpendPage } from './spend.page';
import { TypesPage } from './types.page';
import { WriterPage } from './writer.page';

export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'scripts' },
  { path: 'sign-in', component: SignInPage },
  { path: 'locked', component: LockedPage },
  { path: 'oauth/authorize', component: OAuthAuthorizePage },
  { path: 'scripts', component: ScriptsPage, canActivate: [adminGuard] },
  { path: 'objects', component: ObjectsPage, canActivate: [adminGuard] },
  { path: 'objects/:id', component: ObjectDetailPage, canActivate: [adminGuard] },
  { path: 'health', component: HealthPage, canActivate: [adminGuard] },
  { path: 'review', component: ReviewPage, canActivate: [adminGuard] },
  { path: 'voices', component: ClustersPage, canActivate: [adminGuard] },
  { path: 'audition', component: AuditionPage, canActivate: [adminGuard] },
  { path: 'spend', component: SpendPage, canActivate: [adminGuard] },
  { path: 'writer', component: WriterPage, canActivate: [adminGuard] },
  { path: 'lab', component: LabPage, canActivate: [adminGuard] },
  { path: 'types', component: TypesPage, canActivate: [adminGuard] },
  { path: 'pipeline', component: PipelinePage, canActivate: [adminGuard] },
  { path: 'mcp-console', component: McpPage, canActivate: [adminGuard] },
  { path: 'scripts/new', component: NewScriptPage, canActivate: [adminGuard] },
  { path: 'scripts/:id', component: ScriptEditorPage, canActivate: [adminGuard] },
  { path: '**', redirectTo: 'scripts' },
];
