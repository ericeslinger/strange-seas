import { computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { vi } from 'vitest';

import { BackendService } from './backend.service';
import { ScriptTypesService } from './script-types.service';
import { NewScriptPage, composeScriptId } from './new-script.page';

describe('composeScriptId', () => {
  it('follows the corpus convention', () => {
    expect(composeScriptId('vega', 'sleep', 'any', '01')).toBe('vega__sleep__any__01');
  });
});


class TypesStub {
  types = signal<{ id: string; enabled: boolean }[]>([
    { id: 'dreamy', enabled: true },
    { id: 'historical', enabled: true },
    { id: 'scientific', enabled: true },
    { id: 'informative', enabled: true },
  ]);
  enabledTypes = computed(() => this.types().filter((t) => t.enabled));
  loading = signal(false);
  subscribe = vi.fn();
}

describe('NewScriptPage', () => {
  let backend: { createScript: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    backend = { createScript: vi.fn(async () => ({ ok: true, versionId: 'v1', version: 1 })) };
    TestBed.configureTestingModule({
      imports: [NewScriptPage],
      providers: [provideRouter([]), { provide: BackendService, useValue: backend },
        { provide: ScriptTypesService, useClass: TypesStub }],
    });
  });

  it('previews the composed id and requires object, title and body', async () => {
    const fixture = TestBed.createComponent(NewScriptPage);
    await fixture.whenStable();
    const page = fixture.componentInstance;
    expect(page['valid']()).toBe(false);
    page['objectId'].set('m31');
    page['title'].set('Andromeda');
    page['body'].set('Two and a half million years of travelling.');
    expect(page['scriptId']()).toBe('m31__sleep__any__01');
    expect(page['valid']()).toBe(true);
  });

  it('prefills the object id from the query param without overwriting typing', async () => {
    const fixture = TestBed.createComponent(NewScriptPage);
    fixture.componentRef.setInput('objectId', 'm42');
    await fixture.whenStable();
    expect(fixture.componentInstance['objectId']()).toBe('m42');
    // Once someone has typed, a param change must not fight the field.
    fixture.componentInstance['objectId'].set('vega');
    fixture.componentRef.setInput('objectId', 'm31');
    await fixture.whenStable();
    expect(fixture.componentInstance['objectId']()).toBe('vega');
  });

  it('creates the draft with the composed id and en-US', async () => {
    const fixture = TestBed.createComponent(NewScriptPage);
    await fixture.whenStable();
    const page = fixture.componentInstance;
    page['objectId'].set('m31');
    page['title'].set('Andromeda');
    page['body'].set('Two and a half million years of travelling.');
    await page['create']();
    const sent = backend.createScript.mock.calls[0][0];
    expect(sent.id).toBe('m31__sleep__any__01');
    expect(sent.lang).toBe('en-US');
    expect(sent.tags).toEqual(['dreamy']);
  });
});
