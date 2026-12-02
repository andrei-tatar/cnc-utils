import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { ErrorToastComponent } from './error-toast.component';
import { reportError } from '../pipeline/errors';

describe('ErrorToastComponent', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockReturnValue(undefined);
    vi.useFakeTimers();
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection()],
    });
  });
  afterEach(() => vi.useRealTimers());

  it('shows an error, counts repeats, and goes after a while', async () => {
    const fixture = TestBed.createComponent(ErrorToastComponent);
    reportError('routing a pocket', new Error('unreachable'));
    reportError('routing a pocket', new Error('unreachable'));
    reportError('simulating the cuts', new Error('other'));
    fixture.detectChanges();
    const text = fixture.nativeElement.textContent;
    expect(text).toContain('Something went wrong');
    expect(text).toContain(
      'Error routing a pocket: the geometry kernel crashed (unreachable)',
    );
    expect(text).toContain('×2');
    expect(fixture.componentInstance.toasts().length).toBe(2);

    vi.advanceTimersByTime(10001);
    expect(fixture.componentInstance.toasts().length).toBe(0);
  });

  it('closes on its button', async () => {
    const fixture = TestBed.createComponent(ErrorToastComponent);
    reportError('making a text shape', 'no font');
    fixture.detectChanges();
    fixture.nativeElement.querySelector('.btn-close').click();
    expect(fixture.componentInstance.toasts().length).toBe(0);
  });

  it('stays while pointed at, then goes after its full time', async () => {
    const fixture = TestBed.createComponent(ErrorToastComponent);
    reportError('routing a pocket', 'no tool');
    fixture.detectChanges();
    const container = fixture.nativeElement.querySelector('.toast-container');
    container.dispatchEvent(new MouseEvent('mouseenter'));
    vi.advanceTimersByTime(60000);
    expect(fixture.componentInstance.toasts().length).toBe(1);
    container.dispatchEvent(new MouseEvent('mouseleave'));
    vi.advanceTimersByTime(9000);
    expect(fixture.componentInstance.toasts().length).toBe(1);
    vi.advanceTimersByTime(1001);
    expect(fixture.componentInstance.toasts().length).toBe(0);
  });

  it('says each error once, not its repeats', async () => {
    const fixture = TestBed.createComponent(ErrorToastComponent);
    const toast = fixture.componentInstance;
    reportError('routing a pocket', 'no tool');
    vi.advanceTimersByTime(200);
    expect(toast.alertText()).toBe(
      'Something went wrong. Error routing a pocket: no tool',
    );
    toast.alertText.set('');
    reportError('routing a pocket', 'no tool');
    vi.advanceTimersByTime(200);
    expect(toast.alertText()).toBe('');
    // Only the live region speaks: the toasts aren't alerts themselves.
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[role="alert"]')).toBeNull();
    expect(fixture.nativeElement.querySelectorAll('[aria-live]').length).toBe(
      2,
    );
  });
});
