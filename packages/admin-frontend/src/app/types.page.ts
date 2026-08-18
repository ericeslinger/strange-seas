import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';

import { UpsertScriptTypeRequest } from '@nightsky/schema';

import { BackendService } from './backend.service';
import { ScriptTypesService } from './script-types.service';

interface TypeForm {
  id: string;
  label: string;
  description: string;
  promptAddendum: string;
  enabled: boolean;
  sortOrder: number;
}

/**
 * The script-type registry (PLAN §8/M15, decision 15). Eric expects 5-10 types
 * and does not yet know the spanning set, so this page IS the schema: adding a
 * type here is all it takes for the Writer and the batch flow to offer it.
 * Disabling one keeps its scripts but takes it out of dropdowns and batches.
 */
@Component({
  selector: 'app-types',
  imports: [FormsModule],
  template: `
    <h2>Script types</h2>
    <p class="quiet">
      Each object gets one script per enabled type ("historical", "scientific", …).
      The prompt addendum is the per-type steer appended to the overall prompt for
      agent runs. Existing scripts keep a disabled type's tag; only the dropdowns
      and the batch flow forget it.
    </p>
    @if (types.loading()) {
      <p class="quiet">Loading types…</p>
    } @else if (forms().length === 0) {
      <p class="error">
        No types found — run <code>node tools/seed_script_types.mjs --emulator</code>.
      </p>
    }
    @for (form of forms(); track form.id) {
      <section class="card">
        <div class="bar">
          <h3>{{ form.label }} <span class="quiet mono">{{ form.id }}</span></h3>
          <label class="inline">
            <input type="checkbox" name="enabled-{{ form.id }}" [(ngModel)]="form.enabled" />
            enabled
          </label>
        </div>
        <div class="grid">
          <label>Label <input name="label-{{ form.id }}" [(ngModel)]="form.label" /></label>
          <label>Sort order
            <input name="sort-{{ form.id }}" type="number" step="1" [(ngModel)]="form.sortOrder" />
          </label>
        </div>
        <label class="prompt">Description
          <input name="description-{{ form.id }}" [(ngModel)]="form.description" />
        </label>
        <label class="prompt">Prompt addendum
          <textarea name="addendum-{{ form.id }}" rows="3" [(ngModel)]="form.promptAddendum"></textarea>
        </label>
        <div class="row">
          <button class="primary" (click)="save(form)" [disabled]="busy()">Save type</button>
          @if (savedId() === form.id) { <span class="quiet">Saved.</span> }
          @if (errorId() === form.id) { <span class="error">{{ error() }}</span> }
        </div>
      </section>
    }

    <section class="card">
      <h3>Add a type</h3>
      <div class="grid">
        <label>Id <input name="new-id" [(ngModel)]="newId" class="mono" placeholder="mythological" /></label>
        <label>Label <input name="new-label" [(ngModel)]="newLabel" placeholder="Mythological" /></label>
      </div>
      <label class="prompt">Description
        <input name="new-description" [(ngModel)]="newDescription" />
      </label>
      <label class="prompt">Prompt addendum
        <textarea name="new-addendum" rows="3" [(ngModel)]="newAddendum"></textarea>
      </label>
      <div class="row">
        <button class="primary" (click)="add()" [disabled]="busy() || !newId().trim() || !newLabel().trim()">
          Add type
        </button>
        @if (errorId() === 'new') { <span class="error">{{ error() }}</span> }
      </div>
    </section>
  `,
  styles: `
    .bar { display: flex; gap: 1rem; align-items: baseline; }
    .inline { display: inline-flex; gap: 0.35rem; align-items: center; }
    .grid { display: grid; grid-template-columns: repeat(2, minmax(8rem, 1fr)); gap: 0.75rem; }
    .grid label, .prompt { display: grid; gap: 0.15rem; }
    .prompt { margin-top: 0.75rem; }
    textarea { font-family: inherit; }
    .row { display: flex; gap: 0.75rem; align-items: center; margin-top: 0.75rem; }
  `,
})
export class TypesPage {
  protected readonly types = inject(ScriptTypesService);
  private readonly backend = inject(BackendService);

  protected readonly busy = signal(false);
  protected readonly savedId = signal<string | null>(null);
  protected readonly errorId = signal<string | null>(null);
  protected readonly error = signal<string | null>(null);

  protected readonly newId = signal('');
  protected readonly newLabel = signal('');
  protected readonly newDescription = signal('');
  protected readonly newAddendum = signal('');

  /** Editable copies, rebuilt when Firestore changes underneath. */
  protected readonly forms = computed<TypeForm[]>(() =>
    this.types.types().map((t) => ({
      id: t.id,
      label: t.label,
      description: t.description,
      promptAddendum: t.promptAddendum,
      enabled: t.enabled,
      sortOrder: t.sortOrder,
    })),
  );

  constructor() {
    this.types.subscribe();
  }

  protected async save(form: TypeForm): Promise<void> {
    await this.upsert(form.id, form);
  }

  protected async add(): Promise<void> {
    const forms = this.forms();
    const nextOrder = forms.length ? Math.max(...forms.map((f) => f.sortOrder)) + 1 : 1;
    const ok = await this.upsert('new', {
      id: this.newId().trim(),
      label: this.newLabel().trim(),
      description: this.newDescription().trim(),
      promptAddendum: this.newAddendum().trim(),
      enabled: true,
      sortOrder: nextOrder,
    });
    if (ok) {
      this.newId.set('');
      this.newLabel.set('');
      this.newDescription.set('');
      this.newAddendum.set('');
    }
  }

  private async upsert(errorKey: string, payload: UpsertScriptTypeRequest): Promise<boolean> {
    this.busy.set(true);
    this.savedId.set(null);
    this.errorId.set(null);
    try {
      await this.backend.upsertScriptType(payload);
      this.savedId.set(errorKey);
      return true;
    } catch (err) {
      this.errorId.set(errorKey);
      this.error.set(err instanceof Error ? err.message : String(err));
      return false;
    } finally {
      this.busy.set(false);
    }
  }
}
