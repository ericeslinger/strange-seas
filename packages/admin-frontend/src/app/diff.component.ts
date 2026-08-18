import { Component, computed, input } from '@angular/core';

import { diffWords } from './diff';

/** Two texts, one reading: additions green, removals struck red. */
@Component({
  selector: 'app-diff',
  template: `
    <div class="diff mono">
      @for (segment of segments(); track $index) {
        @switch (segment.type) {
          @case ('added') { <ins>{{ segment.text }}</ins> }
          @case ('removed') { <del>{{ segment.text }}</del> }
          @default { <span>{{ segment.text }}</span> }
        }
      }
    </div>
  `,
  styles: `
    .diff { white-space: pre-wrap; line-height: 1.7; padding: 0.75rem; border: 1px solid var(--line); border-radius: 6px; }
    ins { background: rgba(143, 206, 159, 0.18); color: var(--ok); text-decoration: none; }
    del { background: rgba(229, 143, 143, 0.15); color: var(--danger); }
  `,
})
export class DiffComponent {
  readonly before = input.required<string>();
  readonly after = input.required<string>();
  protected readonly segments = computed(() => diffWords(this.before(), this.after()));
}
