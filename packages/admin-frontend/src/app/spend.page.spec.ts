import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';

import { ConfigLimits } from '@nightsky/schema';

import { BackendService } from './backend.service';
import { CorpusService, ScriptRow } from './corpus.service';
import { SpendPage, monthKeyOf, previousMonthKey } from './spend.page';
import { DayRow, MonthRow, SpendService } from './spend.service';

const THIS_MONTH = monthKeyOf(new Date());
const LAST_MONTH = previousMonthKey(new Date());
const TODAY = new Date().toISOString().slice(0, 10);

class SpendStub {
  months = signal<MonthRow[]>([]);
  days = signal<DayRow[]>([]);
  limits = signal<ConfigLimits | null>(null);
  loading = signal(false);
  subscribe = vi.fn();
}

class CorpusStub {
  scripts = signal<ScriptRow[]>(
    // A ten-script corpus for round corpus-fraction numbers.
    Array.from({ length: 10 }, (_, i) => ({ id: `s${i}`, objectId: `o${i}` })),
  );
  loading = signal(false);
  error = signal<string | null>(null);
  subscribe = vi.fn();
}

describe('previousMonthKey', () => {
  it('handles the January boundary', () => {
    expect(previousMonthKey(new Date('2026-01-15T12:00:00.000Z'))).toBe('2025-12');
    expect(previousMonthKey(new Date('2026-08-17T12:00:00.000Z'))).toBe('2026-07');
  });
});

describe('SpendPage', () => {
  let spend: SpendStub;
  let backend: { updateConfigLimits: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    backend = { updateConfigLimits: vi.fn(async () => ({ ok: true })) };
    TestBed.configureTestingModule({
      imports: [SpendPage],
      providers: [
        { provide: SpendService, useClass: SpendStub },
        { provide: CorpusService, useClass: CorpusStub },
        { provide: BackendService, useValue: backend },
      ],
    });
    spend = TestBed.inject(SpendService) as unknown as SpendStub;
    spend.months.set([
      { uid: 'sleeper', month: THIS_MONTH, characters: 50_000, requests: 40,
        estimatedCostUsd: 1.5, scriptsTouched: ['s1', 's2', 's3'] },
      { uid: 'sleeper', month: LAST_MONTH, characters: 30_000, requests: 25,
        estimatedCostUsd: 0.9, scriptsTouched: [] },
      { uid: 'scraper', month: THIS_MONTH, characters: 400_000, requests: 900,
        estimatedCostUsd: 12, scriptsTouched: ['s0','s1','s2','s3','s4','s5','s6','s7','s8'] },
    ]);
    spend.days.set([
      { uid: 'sleeper', day: TODAY, source: 'usage', characters: 4_000, requests: 3 },
      { uid: 'eric', day: TODAY, source: 'adminUsage', characters: 12_000, requests: 6 },
    ]);
  });

  async function render() {
    const fixture = TestBed.createComponent(SpendPage);
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture;
  }

  it('builds one row per user with month, day and corpus signals', async () => {
    const fixture = await render();
    const rows = fixture.componentInstance['rows']();
    const scraper = rows.find((r) => r.uid === 'scraper')!;
    const sleeper = rows.find((r) => r.uid === 'sleeper')!;

    expect(scraper.corpusFraction).toBeCloseTo(0.9); // enumeration smells
    expect(sleeper.lastMonthCostUsd).toBeCloseTo(0.9);
    expect(sleeper.todayChars).toBe(4_000);
    expect(rows.find((r) => r.uid === 'eric')!.auditionTodayChars).toBe(12_000);
    // Sorted most expensive first.
    expect(rows[0].uid).toBe('scraper');
  });

  it('warns when thresholds are crossed, quiet otherwise', async () => {
    const fixture = await render();
    expect(fixture.componentInstance['warnings']()).toEqual([]);

    spend.limits.set({ monthlyBudgetWarnUsd: 10, perUserMonthlyWarnUsd: 5 });
    fixture.detectChanges();
    const warnings = fixture.componentInstance['warnings']();
    expect(warnings.some((w) => w.includes('Total estimated spend'))).toBe(true);
    expect(warnings.some((w) => w.includes('scraper'))).toBe(true);
    expect(warnings.some((w) => w.includes('sleeper'))).toBe(false);
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('⚠');
  });

  it('saves only the limits that are set', async () => {
    const fixture = await render();
    fixture.componentInstance['auditionDailyChars'].set(80_000);
    await fixture.componentInstance['saveLimits']();
    expect(backend.updateConfigLimits).toHaveBeenCalledWith({ auditionDailyChars: 80_000 });
  });

  it('hydrates and preserves renderDailyChars when updating other thresholds', async () => {
    spend.limits.set({ renderDailyChars: 50_000, monthlyBudgetWarnUsd: 10 });
    const fixture = await render();
    fixture.componentInstance['monthlyBudgetWarnUsd'].set(25);
    await fixture.componentInstance['saveLimits']();
    expect(backend.updateConfigLimits).toHaveBeenCalledWith({
      renderDailyChars: 50_000,
      monthlyBudgetWarnUsd: 25,
    });
  });
});
