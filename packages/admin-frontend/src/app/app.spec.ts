import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { vi } from 'vitest';

import type { User } from 'firebase/auth';

import { App } from './app';
import { SessionService, SessionState } from './session.service';

class SessionStub {
  state = signal<SessionState>('resolving');
  user = signal<User | null | undefined>(undefined);
  signOutUser = vi.fn(async () => undefined);
}

describe('App', () => {
  let session: SessionStub;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [App],
      providers: [provideRouter([]), { provide: SessionService, useClass: SessionStub }],
    });
    session = TestBed.inject(SessionService) as unknown as SessionStub;
  });

  it('shows the wordmark but no nav while signed out', async () => {
    session.state.set('signed-out');
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Strange Seas console');
    expect(el.querySelector('nav')).toBeNull();
  });

  it('shows nav and the signed-in account to an admin', async () => {
    session.state.set('admin');
    session.user.set({ email: 'eric@example.com' } as User);
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('nav')).not.toBeNull();
    expect(el.textContent).toContain('eric@example.com');
  });
});
