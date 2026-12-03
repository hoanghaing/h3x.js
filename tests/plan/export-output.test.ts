// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { printPlan } from '../../src/plan/export/output';

afterEach(() => vi.useRealTimers());

describe('printPlan', () => {
  it('prints the sheet from a hidden iframe sized by @page, then removes it', () => {
    vi.useFakeTimers();
    const iframe = printPlan(
      '<svg xmlns="http://www.w3.org/2000/svg" width="420mm" height="297mm"/>',
      {
        widthMm: 420,
        heightMm: 297,
      },
    );
    const doc = iframe.contentDocument!;
    expect(doc.querySelector('style')!.textContent).toContain(
      '@page { size: 420mm 297mm; margin: 0; }',
    );
    expect(doc.body.innerHTML).toContain('<svg');
    const print = vi.fn();
    iframe.contentWindow!.print = print;
    vi.advanceTimersByTime(100);
    expect(print).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(60_000);
    expect(iframe.isConnected).toBe(false);
  });
});
