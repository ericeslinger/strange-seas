import { z } from 'zod';

import { IsoTimestamp } from './common.js';

// Spend and limits (frontend/PLAN.md §6, §8/M10). usage/* is written by
// functions/ synthesize (atomic increments, fail-open); adminUsage/* by the
// audition cap. Both are read-only to the console under the admin claim.

/** usage/{uid}/months/{YYYY-MM} — the bill. */
export const UsageMonth = z.object({
  characters: z.number().int().min(0),
  requests: z.number().int().min(0),
  estimatedCostUsd: z.number().min(0),
  byProvider: z
    .record(
      z.string(),
      z.object({
        characters: z.number().int().min(0),
        requests: z.number().int().min(0),
      }),
    )
    .optional(),
  /** Distinct scripts ÷ corpus size approaching 1.0 = someone pulling the corpus. */
  scriptsTouched: z.array(z.string()).optional(),
  updatedAt: IsoTimestamp,
});
export type UsageMonth = z.infer<typeof UsageMonth>;

/** usage/{uid}/days/{YYYY-MM-DD} — the abuse signal. */
export const UsageDay = z.object({
  characters: z.number().int().min(0),
  requests: z.number().int().min(0),
  estimatedCostUsd: z.number().min(0),
  updatedAt: IsoTimestamp,
});
export type UsageDay = z.infer<typeof UsageDay>;

/**
 * config/limits — thresholds the console warns at, and the audition cap the
 * server enforces. All one budget in the end (Eric's credit card); audition is
 * tracked separately but warned about alongside everything else (PLAN §3.4).
 */
export const ConfigLimits = z.object({
  /** Enforced server-side per admin per day (previewSynthesis). */
  auditionDailyChars: z.number().int().min(0).optional(),
  /** Enforced server-side per admin per day (cacheScriptAudio / renderJobWorker). */
  renderDailyChars: z.number().int().min(0).optional(),
  /** Console warning threshold: total estimated cost this month, all users. */
  monthlyBudgetWarnUsd: z.number().min(0).optional(),
  /** Console warning threshold: any single user's estimated cost this month. */
  perUserMonthlyWarnUsd: z.number().min(0).optional(),
});
export type ConfigLimits = z.infer<typeof ConfigLimits>;

export const UpdateConfigLimitsRequest = ConfigLimits;
export type UpdateConfigLimitsRequest = ConfigLimits;
