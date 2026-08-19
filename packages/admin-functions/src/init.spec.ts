import { describe, expect, it } from 'vitest';

import * as adminFunctions from './index.js';

/**
 * The regression pin for PLAN §1 N1: global options are captured at endpoint
 * declaration time, so if init.js ever stops evaluating before the endpoint
 * modules (an import reordered, the setGlobalOptions call moved back inline),
 * every endpoint silently reverts to the compute default identity with no
 * instance cap — exactly the prod state this suite exists to prevent.
 */
describe('global options actually reach the declared endpoints', () => {
  const endpoints = Object.entries(adminFunctions).filter(
    ([, fn]) => typeof fn === 'function' && '__endpoint' in (fn as object),
  );

  it('finds the endpoint manifest on the export set', () => {
    expect(endpoints.length).toBeGreaterThan(0);
  });

  it.each(endpoints.map(([name, fn]) => [name, fn] as const))(
    '%s runs as nightsky-admin@ with the instance cap',
    (_name, fn) => {
      const endpoint = (fn as unknown as { __endpoint: Record<string, unknown> }).__endpoint;
      expect(endpoint.serviceAccountEmail).toBe(
        'nightsky-admin@narrated-night-sky.iam.gserviceaccount.com',
      );
      expect(endpoint.maxInstances).toBe(4);
      expect(endpoint.region).toEqual(['us-central1']);
    },
  );
});
