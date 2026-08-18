import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';

import type { User } from 'firebase/auth';

import { LockedPage } from './locked.page';
import { SessionService } from './session.service';

class SessionStub {
  user = signal<User | null | undefined>({ email: 'stranger@example.com' } as User);
  signOutUser = vi.fn(async () => undefined);
}

describe('LockedPage', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [LockedPage],
      providers: [{ provide: SessionService, useClass: SessionStub }],
    });
  });

  it('names the account and offers the way out', async () => {
    const fixture = TestBed.createComponent(LockedPage);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('stranger@example.com');
    expect(el.textContent).toContain('No admin grant');

    (el.querySelector('button') as HTMLButtonElement).click();
    const session = TestBed.inject(SessionService) as unknown as SessionStub;
    expect(session.signOutUser).toHaveBeenCalled();
  });
});
