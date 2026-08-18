import { Component, inject } from '@angular/core';

import { CorpusService } from './corpus.service';

/** The corpus, live from Firestore. Read-only in phase 1; the editor is M6. */
@Component({
  selector: 'app-scripts',
  template: `
    <h2>Scripts</h2>
    @if (corpus.error(); as error) {
      <p class="error">{{ error }}</p>
    } @else if (corpus.loading()) {
      <p class="quiet">Loading the corpus…</p>
    } @else {
      <p class="quiet">{{ corpus.scripts().length }} scripts</p>
      <table>
        <thead>
          <tr>
            <th>id</th>
            <th>object</th>
            <th>mode</th>
            <th>kind</th>
            <th>tags</th>
            <th>rev</th>
            <th>state</th>
          </tr>
        </thead>
        <tbody>
          @for (script of corpus.scripts(); track script.id) {
            <tr>
              <td class="mono">{{ script.id }}</td>
              <td>{{ script.objectId }}</td>
              <td>{{ script.mode }}</td>
              <td>{{ script.kind }}</td>
              <td class="quiet">{{ script.tags?.join(', ') }}</td>
              <td>{{ script.revision }}</td>
              <td>
                @if (script.enabled === false) {
                  <span class="error">disabled</span>
                } @else {
                  <span class="quiet">live</span>
                }
              </td>
            </tr>
          } @empty {
            <tr><td colspan="7" class="quiet">The corpus is empty.</td></tr>
          }
        </tbody>
      </table>
    }
  `,
})
export class ScriptsPage {
  protected readonly corpus = inject(CorpusService);

  constructor() {
    this.corpus.subscribe();
  }
}
