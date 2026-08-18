/** listLlmModels against the emulator: the fixture list, deterministically. */
import { beforeAll, describe, expect, it } from 'vitest';

import { ListLlmModelsResponse } from '@nightsky/schema';

import { Account, call, createAccount, makeAdmin } from './testing/emulator.js';

let admin: Account;

beforeAll(async () => {
  admin = await createAccount('models-admin');
  await makeAdmin(admin);
});

describe('listLlmModels', () => {
  it('returns both providers and no errors in the emulator', async () => {
    const r = await call('listLlmModels', {}, admin.idToken);
    expect(r.result, JSON.stringify(r.error)).toBeDefined();
    const response = ListLlmModelsResponse.parse(r.result);
    expect(response.errors).toEqual([]);
    const providers = new Set(response.models.map((m) => m.provider));
    expect(providers).toEqual(new Set(['anthropic', 'gemini']));
    // The fixture must never spend: model ids here are display data only.
    expect(response.models.length).toBeGreaterThanOrEqual(4);
  });
});
