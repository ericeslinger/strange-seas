import { Component, computed, effect, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';

import { BackendService } from './backend.service';
import { CorpusService } from './corpus.service';
import { SpendService } from './spend.service';

export interface UserSpendRow {
  uid: string;
  thisMonthChars: number;
  thisMonthRequests: number;
  thisMonthCostUsd: number;
  lastMonthCostUsd: number;
  todayChars: number;
  todayRequests: number;
  /** Distinct scripts touched this month ÷ corpus size. Near 1.0 = pulling the corpus. */
  corpusFraction: number;
  auditionTodayChars: number;
}

export function monthKeyOf(now: Date): string {
  return now.toISOString().slice(0, 7);
}
export function previousMonthKey(now: Date): string {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
  return d.toISOString().slice(0, 7);
}

/**
 * Spend and abuse (PLAN §8/M10). Signals chosen for what they mean: characters
 * are the actual bill; requests separate automation from a person sleeping;
 * corpus fraction near 1.0 is enumeration; audition spend is the unmetered-
 * feeling faucet, watched like everything else. All one budget in the end.
 */
@Component({
  selector: 'app-spend',
  imports: [FormsModule],
  template: `
    @for (warning of warnings(); track warning) {
      <p class="banner error">⚠ {{ warning }}</p>
    }
    <h2>Spend</h2>
    @if (spend.loading()) {
      <p class="quiet">Loading usage…</p>
    } @else {
      <section class="card">
        <h3>
          This month · \${{ totalThisMonthUsd().toFixed(2) }} estimated
          <span class="quiet">({{ monthKey }})</span>
        </h3>
        <table>
          <thead>
            <tr>
              <th>user</th>
              <th>chars (month)</th>
              <th>requests (month)</th>
              <th>est. cost</th>
              <th>last month</th>
              <th>chars today</th>
              <th>requests today</th>
              <th>corpus touched</th>
              <th>audition today</th>
            </tr>
          </thead>
          <tbody>
            @for (row of rows(); track row.uid) {
              <tr>
                <td class="mono">{{ row.uid }}</td>
                <td>{{ row.thisMonthChars.toLocaleString() }}</td>
                <td>{{ row.thisMonthRequests }}</td>
                <td>\${{ row.thisMonthCostUsd.toFixed(3) }}</td>
                <td class="quiet">\${{ row.lastMonthCostUsd.toFixed(3) }}</td>
                <td>{{ row.todayChars.toLocaleString() }}</td>
                <td>{{ row.todayRequests }}</td>
                <td [class.error]="row.corpusFraction > 0.8">
                  {{ (row.corpusFraction * 100).toFixed(0) }}%
                </td>
                <td>{{ row.auditionTodayChars.toLocaleString() }}</td>
              </tr>
            } @empty {
              <tr><td colspan="9" class="quiet">Nothing metered yet.</td></tr>
            }
          </tbody>
        </table>
      </section>

      <section class="card">
        <h3>Limits and warnings</h3>
        <p class="quiet">
          The audition and render-cache caps are enforced server-side per admin per day. The budget
          lines only warn — GCP has no true billing cap, so the ceiling is
          attention (PROGRESS §6).
        </p>
        <div class="grid">
          <label>Audition cap (chars/day/admin)
            <input name="auditionDailyChars" type="number" min="0" [(ngModel)]="auditionDailyChars" />
          </label>
          <label>Render cache cap (chars/day/admin)
            <input name="renderDailyChars" type="number" min="0" [(ngModel)]="renderDailyChars" />
          </label>
          <label>Warn at monthly total (USD)
            <input name="monthlyBudgetWarnUsd" type="number" min="0" step="0.5" [(ngModel)]="monthlyBudgetWarnUsd" />
          </label>
          <label>Warn at per-user monthly (USD)
            <input name="perUserMonthlyWarnUsd" type="number" min="0" step="0.5" [(ngModel)]="perUserMonthlyWarnUsd" />
          </label>
        </div>
        <div class="row">
          <button class="primary" (click)="saveLimits()" [disabled]="busy()">Save limits</button>
          @if (saved()) { <span class="quiet">Saved.</span> }
          @if (error()) { <span class="error">{{ error() }}</span> }
        </div>
      </section>
    }
  `,
  styles: `
    .banner { border: 1px solid var(--danger); border-radius: 6px; padding: 0.5rem 0.75rem; }
    .grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 0.75rem; }
    .grid label { display: grid; gap: 0.15rem; }
    .row { display: flex; gap: 0.75rem; align-items: center; margin-top: 0.75rem; }
  `,
})
export class SpendPage {
  protected readonly spend = inject(SpendService);
  private readonly corpus = inject(CorpusService);
  private readonly backend = inject(BackendService);

  protected readonly monthKey = monthKeyOf(new Date());
  private readonly lastMonthKey = previousMonthKey(new Date());
  private readonly todayKey = new Date().toISOString().slice(0, 10);

  protected readonly busy = signal(false);
  protected readonly saved = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly auditionDailyChars = signal<number | null>(null);
  protected readonly renderDailyChars = signal<number | null>(null);
  protected readonly monthlyBudgetWarnUsd = signal<number | null>(null);
  protected readonly perUserMonthlyWarnUsd = signal<number | null>(null);
  private hydratedLimits = false;

  constructor() {
    this.spend.subscribe();
    this.corpus.subscribe();
    effect(() => {
      const limits = this.spend.limits();
      if (limits && !this.hydratedLimits) {
        this.hydratedLimits = true;
        this.auditionDailyChars.set(limits.auditionDailyChars ?? null);
        this.renderDailyChars.set(limits.renderDailyChars ?? null);
        this.monthlyBudgetWarnUsd.set(limits.monthlyBudgetWarnUsd ?? null);
        this.perUserMonthlyWarnUsd.set(limits.perUserMonthlyWarnUsd ?? null);
      }
    });
  }

  protected readonly rows = computed<UserSpendRow[]>(() => {
    const corpusSize = Math.max(
      1,
      this.corpus.scripts().filter((s) => s.objectId).length,
    );
    const byUid = new Map<string, UserSpendRow>();
    const row = (uid: string): UserSpendRow => {
      const existing = byUid.get(uid);
      if (existing) return existing;
      const fresh: UserSpendRow = {
        uid, thisMonthChars: 0, thisMonthRequests: 0, thisMonthCostUsd: 0,
        lastMonthCostUsd: 0, todayChars: 0, todayRequests: 0, corpusFraction: 0,
        auditionTodayChars: 0,
      };
      byUid.set(uid, fresh);
      return fresh;
    };

    for (const m of this.spend.months()) {
      if (m.month === this.monthKey) {
        const r = row(m.uid);
        r.thisMonthChars = m.characters;
        r.thisMonthRequests = m.requests;
        r.thisMonthCostUsd = m.estimatedCostUsd;
        r.corpusFraction = m.scriptsTouched.length / corpusSize;
      } else if (m.month === this.lastMonthKey) {
        row(m.uid).lastMonthCostUsd = m.estimatedCostUsd;
      }
    }
    for (const d of this.spend.days()) {
      if (d.day !== this.todayKey) continue;
      const r = row(d.uid);
      if (d.source === 'usage') {
        r.todayChars = d.characters;
        r.todayRequests = d.requests;
      } else {
        r.auditionTodayChars = d.characters;
      }
    }
    return [...byUid.values()].sort((a, b) => b.thisMonthCostUsd - a.thisMonthCostUsd);
  });

  protected readonly totalThisMonthUsd = computed(() =>
    this.rows().reduce((sum, r) => sum + r.thisMonthCostUsd, 0),
  );

  protected readonly warnings = computed<string[]>(() => {
    const limits = this.spend.limits();
    const out: string[] = [];
    if (limits?.monthlyBudgetWarnUsd != null && this.totalThisMonthUsd() > limits.monthlyBudgetWarnUsd) {
      out.push(
        `Total estimated spend this month ($${this.totalThisMonthUsd().toFixed(2)}) ` +
          `is over the $${limits.monthlyBudgetWarnUsd} warning line.`,
      );
    }
    if (limits?.perUserMonthlyWarnUsd != null) {
      for (const r of this.rows()) {
        if (r.thisMonthCostUsd > limits.perUserMonthlyWarnUsd) {
          out.push(
            `${r.uid} is at $${r.thisMonthCostUsd.toFixed(2)} this month ` +
              `(warn line $${limits.perUserMonthlyWarnUsd}).`,
          );
        }
      }
    }
    return out;
  });

  protected async saveLimits(): Promise<void> {
    this.busy.set(true);
    this.saved.set(false);
    this.error.set(null);
    try {
      await this.backend.updateConfigLimits({
        ...(this.auditionDailyChars() != null ? { auditionDailyChars: this.auditionDailyChars()! } : {}),
        ...(this.renderDailyChars() != null ? { renderDailyChars: this.renderDailyChars()! } : {}),
        ...(this.monthlyBudgetWarnUsd() != null ? { monthlyBudgetWarnUsd: this.monthlyBudgetWarnUsd()! } : {}),
        ...(this.perUserMonthlyWarnUsd() != null ? { perUserMonthlyWarnUsd: this.perUserMonthlyWarnUsd()! } : {}),
      });
      this.saved.set(true);
    } catch (err) {
      this.error.set(err instanceof Error ? err.message : String(err));
    } finally {
      this.busy.set(false);
    }
  }
}
