import { Component, computed, input } from '@angular/core';

import { diffWords, splitPanes } from './diff';

/**
 * Two texts, one comparison. The default is two panes, older left / newer
 * right, because a script update is usually a full rewrite and an interleaved
 * word-diff of one is noise (PLAN §1 N8); 'words' keeps the interleaved view
 * for the rare true edit. Both views come from the same diffWords segments.
 */
@Component({
  selector: 'app-diff',
  template: `
    @if (mode() === 'words') {
      <div class="diff mono">
        @for (segment of segments(); track $index) {
          @switch (segment.type) {
            @case ('added') { <ins>{{ segment.text }}</ins> }
            @case ('removed') { <del>{{ segment.text }}</del> }
            @default { <span>{{ segment.text }}</span> }
          }
        }
      </div>
    } @else {
      <div class="panes">
        <div>
          <p class="quiet label">older</p>
          <div class="diff mono">
            @for (segment of panes().left; track $index) {
              @if (segment.type === 'removed') { <del>{{ segment.text }}</del> }
              @else { <span>{{ segment.text }}</span> }
            }
          </div>
        </div>
        <div>
          <p class="quiet label">newer</p>
          <div class="diff mono">
            @for (segment of panes().right; track $index) {
              @if (segment.type === 'added') { <ins>{{ segment.text }}</ins> }
              @else { <span>{{ segment.text }}</span> }
            }
          </div>
        </div>
      </div>
    }
  `,
  styles: `
    .diff { white-space: pre-wrap; line-height: 1.7; padding: 0.75rem; border: 1px solid var(--line); border-radius: 6px; }
    ins { background: rgba(143, 206, 159, 0.18); color: var(--ok); text-decoration: none; }
    del { background: rgba(229, 143, 143, 0.15); color: var(--danger); }
    .panes { display: grid; grid-template-columns: 1fr 1fr; gap: 0.75rem; align-items: start; }
    .label { margin: 0 0 0.25rem; font-size: 0.8rem; }
  `,
})
export class DiffComponent {
  readonly before = input.required<string>();
  readonly after = input.required<string>();
  readonly mode = input<'split' | 'words'>('split');
  protected readonly segments = computed(() => diffWords(this.before(), this.after()));
  protected readonly panes = computed(() => splitPanes(this.segments()));
}
