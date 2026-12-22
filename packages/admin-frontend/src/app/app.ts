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
          <a routerLink="/objects" routerLinkActive="active">Objects</a>
          <a routerLink="/voices" routerLinkActive="active">Voices</a>
          <a routerLink="/audition" routerLinkActive="active">Audition</a>
          <a routerLink="/spend" routerLinkActive="active">Spend</a>
          <a routerLink="/writer" routerLinkActive="active">Writer</a>
          <a routerLink="/lab" routerLinkActive="active">Lab</a>
          <a routerLink="/types" routerLinkActive="active">Types</a>
          <a routerLink="/pipeline" routerLinkActive="active">Pipeline</a>
          <a routerLink="/review" routerLinkActive="active">Review</a>
          <a routerLink="/health" routerLinkActive="active">Health</a>
          <a routerLink="/mcp-console" routerLinkActive="active">MCP</a>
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
      background: var(--panel);
    }
    /* The lockup, per research/brand.md: mark at roughly cap height, wordmark in
       Spectral. The mark is the only ember thing in the chrome, which is what makes
       it read as the mark rather than as another link. */
    .wordmark { font-weight: 600; font-size: 1.02rem; white-space: nowrap; }
    .wordmark svg { vertical-align: -0.08em; color: var(--accent); margin-right: 0.15rem; }
    /* Nav is the app's eyebrow treatment: mono, letter-spaced, uppercase. The active
       tab is carried by ink weight and a rule, not by colour alone. */
    nav { display: flex; gap: 1.1rem; font: 500 0.72rem/1 var(--mono); letter-spacing: 0.1em; text-transform: uppercase; }
    nav a { color: var(--quiet); padding-bottom: 0.25rem; border-bottom: 1px solid transparent; }
    nav a:hover { color: var(--ink); text-decoration: none; }
    nav a.active { color: var(--ink); border-bottom-color: var(--accent); text-decoration: none; }
    .who { margin-left: auto; display: flex; gap: 0.75rem; align-items: baseline; font-family: var(--mono); font-size: 0.8rem; }
    main { max-width: 72rem; margin: 0 auto; padding: 1.5rem 1.5rem 4rem; }
  `,
})
export class App {
  protected readonly session = inject(SessionService);
}
