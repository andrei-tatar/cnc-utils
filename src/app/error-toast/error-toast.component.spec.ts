import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { ErrorToastComponent } from './error-toast.component';
import { reportError } from '../pipeline/errors';

describe('ErrorToastComponent', () => {
  beforeEach(() => {
    spyOn(console, 'error');
    jasmine.clock().install();
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection()],
    });
  });
  afterEach(() => jasmine.clock().uninstall());

  it('shows an error, counts repeats, and goes after a while', async () => {
    const fixture = TestBed.createComponent(ErrorToastComponent);
    reportError('routing a pocket', new Error('unreachable'));
    reportError('routing a pocket', new Error('unreachable'));
    reportError('simulating the cuts', new Error('other'));
    await fixture.whenStable();
    const text = fixture.nativeElement.textContent;
    expect(text).toContain('Something went wrong');
    expect(text).toContain(
      'Error routing a pocket: the geometry kernel crashed (unreachable)',
    );
    expect(text).toContain('×2');
    expect(fixture.componentInstance.toasts().length).toBe(2);

    jasmine.clock().tick(10_001);
    expect(fixture.componentInstance.toasts().length).toBe(0);
  });

  it('closes on its button', async () => {
    const fixture = TestBed.createComponent(ErrorToastComponent);
    reportError('making a text shape', 'no font');
    await fixture.whenStable();
    fixture.nativeElement.querySelector('.btn-close').click();
    expect(fixture.componentInstance.toasts().length).toBe(0);
  });

  it('stays while pointed at, then goes after its full time', async () => {
    const fixture = TestBed.createComponent(ErrorToastComponent);
    reportError('routing a pocket', 'no tool');
    await fixture.whenStable();
    const container = fixture.nativeElement.querySelector('.toast-container');
    container.dispatchEvent(new MouseEvent('mouseenter'));
    jasmine.clock().tick(60_000);
    expect(fixture.componentInstance.toasts().length).toBe(1);
    container.dispatchEvent(new MouseEvent('mouseleave'));
    jasmine.clock().tick(9_000);
    expect(fixture.componentInstance.toasts().length).toBe(1);
    jasmine.clock().tick(1_001);
    expect(fixture.componentInstance.toasts().length).toBe(0);
  });

  it('says each error once, not its repeats', async () => {
    const fixture = TestBed.createComponent(ErrorToastComponent);
    const toast = fixture.componentInstance;
    reportError('routing a pocket', 'no tool');
    jasmine.clock().tick(200);
    expect(toast.alertText()).toBe(
      'Something went wrong. Error routing a pocket: no tool',
    );
    toast.alertText.set('');
    reportError('routing a pocket', 'no tool');
    jasmine.clock().tick(200);
    expect(toast.alertText()).toBe('');
    // Only the live region speaks: the toasts aren't alerts themselves.
    await fixture.whenStable();
    expect(fixture.nativeElement.querySelector('[role="alert"]')).toBeNull();
    expect(fixture.nativeElement.querySelectorAll('[aria-live]').length).toBe(
      2,
    );
  });
});
