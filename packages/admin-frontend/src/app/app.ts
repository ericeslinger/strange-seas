import { Component, inject } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';

import { SessionService } from './session.service';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, RouterLink, RouterLinkActive],
  template: `
    <header>
      <span class="wordmark">
        <svg viewBox="0 0 120 120" width="14" height="14" aria-hidden="true"><path d="M67.5 18.7 A42 42 0 1 0 67.5 101.3 A42 42 0 0 1 67.5 18.7 Z" fill="currentColor" transform="rotate(-30 60 60)"/></svg>
        Strange Seas console
      </span>
      @if (session.state() === 'admin') {
        <nav>
          <a routerLink="/scripts" routerLinkActive="active">Scripts</a>
          <a routerLink="/voices" routerLinkActive="active">Voices</a>
          <a routerLink="/audition" routerLinkActive="active">Audition</a>
          <a routerLink="/spend" routerLinkActive="active">Spend</a>
          <a routerLink="/writer" routerLinkActive="active">Writer</a>
          <a routerLink="/types" routerLinkActive="active">Types</a>
          <a routerLink="/pipeline" routerLinkActive="active">Pipeline</a>
          <a routerLink="/health" routerLinkActive="active">Health</a>
        </nav>
        <span class="who quiet">
          {{ session.user()?.email }}
          <button class="link" (click)="session.signOutUser()">sign out</button>
        </span>
      }
    </header>
    <main>
      <router-outlet />
    </main>
  `,
  styles: `
    header {
      display: flex; align-items: baseline; gap: 1.5rem;
      padding: 0.75rem 1.5rem; border-bottom: 1px solid var(--line);
    }
    .wordmark { font-weight: 600; }
    .wordmark svg { vertical-align: -0.08em; }
    nav { display: flex; gap: 1rem; }
    nav a.active { text-decoration: underline; }
    .who { margin-left: auto; display: flex; gap: 0.75rem; align-items: baseline; }
    main { max-width: 72rem; margin: 0 auto; padding: 1rem 1.5rem 4rem; }
  `,
})
export class App {
  protected readonly session = inject(SessionService);
}
