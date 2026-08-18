import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, UrlTree } from '@angular/router';
import { provideRouter } from '@angular/router';

import { adminGuard } from './admin.guard';
import { SessionService, SessionState } from './session.service';

class SessionStub {
  state = signal<SessionState>('resolving');
}

async function runGuard(): Promise<boolean | UrlTree> {
  return TestBed.runInInjectionContext(
    () => adminGuard({} as never, {} as never) as Promise<boolean | UrlTree>,
  );
}

describe('adminGuard', () => {
  let session: SessionStub;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: SessionService, useClass: SessionStub }],
    });
    session = TestBed.inject(SessionService) as unknown as SessionStub;
  });

  it('admits an admin', async () => {
    session.state.set('admin');
    expect(await runGuard()).toBe(true);
  });

  it('sends the signed-out to sign-in', async () => {
    session.state.set('signed-out');
    const result = await runGuard();
    expect(result.toString()).toBe('/sign-in');
  });

  it('sends the granted-nothing to the locked screen', async () => {
    session.state.set('not-admin');
    const result = await runGuard();
    expect(result.toString()).toBe('/locked');
  });

  it('waits out the resolving state rather than flashing a verdict', async () => {
    session.state.set('resolving');
    const pending = runGuard();
    // Still resolving: the guard must not have answered yet.
    let settled = false;
    void pending.then(() => (settled = true));
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(settled).toBe(false);

    session.state.set('admin');
    expect(await pending).toBe(true);
  });
});
