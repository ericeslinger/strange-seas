import { Component, computed, inject, input, model, signal } from '@angular/core';

import { CatalogObjectRow, CatalogObjectsService } from './catalog-objects.service';

/**
 * Rank the catalogue against what was typed. An id prefix beats a name prefix
 * beats a substring anywhere (id, name, alias or designation) — so "m1" puts
 * m1 first rather than m100…m110 in document order, and "vega" works, and so
 * does "NGC 1952". Exported pure for the spec.
 */
export function rankObjects(objects: CatalogObjectRow[], query: string, limit = 30): CatalogObjectRow[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return objects.slice(0, limit);
  const scored: { row: CatalogObjectRow; score: number }[] = [];
  for (const row of objects) {
    const id = row.id.toLowerCase();
    const name = (row.displayName ?? '').toLowerCase();
    const rest = [
      ...(row.aliases ?? []),
      ...Object.values(row.catalog ?? {}).filter((v) => v != null).map((v) => String(v)),
    ].map((v) => v.toLowerCase());
    let score: number | null = null;
    if (id === needle) score = 0;
    else if (id.startsWith(needle)) score = 1;
    else if (name.startsWith(needle) || name.startsWith(`the ${needle}`)) score = 2;
    else if (rest.some((v) => v.startsWith(needle))) score = 3;
    else if (id.includes(needle) || name.includes(needle) || rest.some((v) => v.includes(needle)))
      score = 4;
    if (score != null) scored.push({ row, score });
  }
  // Ties break toward the shorter id ("m1" over "m10"), then alphabetically —
  // sort() is stable, but the input arrives in whatever order Firestore sent.
  scored.sort(
    (a, b) =>
      a.score - b.score || a.row.id.length - b.row.id.length || a.row.id.localeCompare(b.row.id),
  );
  return scored.slice(0, limit).map((s) => s.row);
}

/**
 * A combobox over the 688-object catalogue. The datalist it replaces put
 * every object in one native dropdown, which at this size neither filters
 * visibly nor scrolls usefully — this one narrows as you type (id, display
 * name, aliases, designations) and writes the chosen ID into the model. The
 * model holds whatever is typed; the parent still validates with its own
 * known-object check, exactly as it did for the datalist.
 */
@Component({
  selector: 'app-object-picker',
  template: `
    <div class="picker">
      <input
        class="mono"
        [attr.name]="name()"
        [attr.placeholder]="placeholder"
        [attr.aria-label]="label()"
        autocomplete="off"
        [value]="value()"
        (input)="onType($event)"
        (focus)="open.set(true)"
        (blur)="onBlur()"
        (keydown)="onKey($event)"
      />
      @if (open() && matches().length) {
        <ul role="listbox">
          @for (row of matches(); track row.id; let i = $index) {
            <li
              role="option"
              [class.active]="i === active()"
              [attr.aria-selected]="i === active()"
              (mousedown)="pick(row.id, $event)"
            >
              <span class="mono">{{ row.id }}</span>
              <span class="name">{{ row.displayName }}</span>
              <span class="quiet">{{ row.kind?.toLowerCase() }}@if (row.tier) { · t{{ row.tier }} }</span>
            </li>
          }
        </ul>
      }
    </div>
  `,
  styles: `
    .picker { position: relative; }
    input { width: 100%; }
    ul {
      position: absolute; z-index: 30; left: 0; right: 0; margin: 0.15rem 0 0; padding: 0.25rem;
      list-style: none; max-height: 16rem; overflow-y: auto;
      background: var(--panel); border: 1px solid var(--line); border-radius: 6px;
      box-shadow: 0 6px 24px rgb(0 0 0 / 0.5);
    }
    li {
      display: flex; gap: 0.6rem; align-items: baseline; padding: 0.3rem 0.5rem;
      border-radius: 4px; cursor: pointer; font-size: 0.9rem;
    }
    li.active, li:hover { background: var(--bg); }
    li .name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    li .quiet { margin-left: auto; white-space: nowrap; }
  `,
})
export class ObjectPickerComponent {
  protected readonly catalog = inject(CatalogObjectsService);

  /** The typed-or-picked value — an object id once a row is picked. */
  readonly value = model('');
  /** Form-control name — kept distinct per usage so tests can address one picker. */
  readonly name = input('objectPicker');
  readonly label = input('Object');
  readonly placeholder = 'm11, vega, andromeda…';

  protected readonly open = signal(false);
  protected readonly active = signal(0);

  protected readonly matches = computed(() => rankObjects(this.catalog.objects(), this.value()));

  constructor() {
    this.catalog.subscribe();
  }

  protected onType(event: Event): void {
    this.value.set((event.target as HTMLInputElement).value);
    this.open.set(true);
    this.active.set(0);
  }

  protected onBlur(): void {
    // mousedown on an option fires before blur and closes the list itself.
    setTimeout(() => this.open.set(false), 120);
  }

  protected pick(id: string, event: MouseEvent): void {
    event.preventDefault(); // keep focus so the form's change detection settles calmly
    this.value.set(id);
    this.open.set(false);
  }

  protected onKey(event: KeyboardEvent): void {
    if (!this.open() && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      this.open.set(true);
      return;
    }
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        this.active.set(Math.min(this.active() + 1, this.matches().length - 1));
        break;
      case 'ArrowUp':
        event.preventDefault();
        this.active.set(Math.max(this.active() - 1, 0));
        break;
      case 'Enter': {
        const row = this.matches()[this.active()];
        if (this.open() && row) {
          event.preventDefault();
          this.value.set(row.id);
          this.open.set(false);
        }
        break;
      }
      case 'Escape':
        this.open.set(false);
        break;
    }
  }
}
