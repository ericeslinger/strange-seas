import { computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';

import { BackendService } from './backend.service';
import { ScriptTypesService } from './script-types.service';
import { TypesPage } from './types.page';

class TypesStub {
  types = signal([
    {
      id: 'dreamy',
      label: 'Dreamy',
      description: 'Images over information.',
      promptAddendum: 'Favour imagery.',
      enabled: true,
      sortOrder: 1,
    },
    {
      id: 'historical',
      label: 'Historical',
      description: 'The people who looked first.',
      promptAddendum: 'Centre the people.',
      enabled: false,
      sortOrder: 2,
    },
  ]);
  enabledTypes = computed(() => this.types().filter((t) => t.enabled));
  loading = signal(false);
  subscribe = vi.fn();
}

describe('TypesPage', () => {
  let backend: { upsertScriptType: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    backend = { upsertScriptType: vi.fn(async () => ({ ok: true })) };
    TestBed.configureTestingModule({
      imports: [TypesPage],
      providers: [
        { provide: BackendService, useValue: backend },
        { provide: ScriptTypesService, useClass: TypesStub },
      ],
    });
  });

  it('renders an editable form per type, disabled ones included', async () => {
    const fixture = TestBed.createComponent(TypesPage);
    await fixture.whenStable();
    expect(fixture.componentInstance['forms']().map((f) => f.id)).toEqual([
      'dreamy',
      'historical',
    ]);
  });

  it('saves an edited type through the callable', async () => {
    const fixture = TestBed.createComponent(TypesPage);
    await fixture.whenStable();
    const page = fixture.componentInstance;
    const form = page['forms']()[0];
    form.promptAddendum = 'Favour imagery, always.';
    await page['save'](form);
    expect(backend.upsertScriptType).toHaveBeenCalledWith({
      id: 'dreamy',
      label: 'Dreamy',
      description: 'Images over information.',
      promptAddendum: 'Favour imagery, always.',
      enabled: true,
      sortOrder: 1,
    });
  });

  it('adds a new type with the next sort order and clears the form', async () => {
    const fixture = TestBed.createComponent(TypesPage);
    await fixture.whenStable();
    const page = fixture.componentInstance;
    page['newId'].set('mythological');
    page['newLabel'].set('Mythological');
    page['newAddendum'].set('Tell the stories.');
    await page['add']();
    expect(backend.upsertScriptType).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'mythological', sortOrder: 3, enabled: true }),
    );
    expect(page['newId']()).toBe('');
  });

  it('shows the callable error against the row that failed', async () => {
    backend.upsertScriptType.mockRejectedValueOnce(new Error('nope'));
    const fixture = TestBed.createComponent(TypesPage);
    await fixture.whenStable();
    const page = fixture.componentInstance;
    await page['save'](page['forms']()[0]);
    expect(page['errorId']()).toBe('dreamy');
    expect(page['error']()).toBe('nope');
  });
});
