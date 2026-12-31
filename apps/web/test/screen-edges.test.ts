// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  followScreenEdges,
  insetsWithin,
  missingHeight,
  onEdges,
  pageHeight,
  readEdges,
} from '../src/lib/screen-edges.ts';

const iphone = { width: 393, height: 852 };

describe('a page shorter than the screen', () => {
  it("is a status bar's worth short, held upright or on its side", () => {
    expect(missingHeight({ width: 393, height: 793 }, iphone)).toBe(59);
    expect(missingHeight({ width: 393, height: 852 }, iphone)).toBe(0);
    expect(missingHeight({ width: 852, height: 393 }, iphone)).toBe(0);
    expect(missingHeight({ width: 852, height: 373 }, iphone)).toBe(20);
  });

  it("isn't, when something else makes it smaller (a split screen, a keyboard)", () => {
    expect(missingHeight({ width: 393, height: 500 }, iphone)).toBe(0);
    expect(missingHeight({ width: 320, height: 800 }, iphone)).toBe(0);
  });

  it('is only filled when the page runs up behind the clock', () => {
    const both = (short: number) => ({ page: short, layer: short });
    // See-through bar: the strip at the bottom is an iOS fault.
    expect(readEdges(both(59), 59)).toEqual({ short: 59, pageShort: 59, solidBar: false });
    // Solid bar (added to the home screen before): the page starts below it, and ends at the
    // bottom of the screen. Filling it would push the controls off the screen.
    expect(readEdges(both(59), 0)).toEqual({ short: 0, pageShort: 0, solidBar: true });
    expect(readEdges(both(0), 59)).toEqual({ short: 0, pageShort: 0, solidBar: false });
    expect(readEdges(both(0), 0)).toEqual({ short: 0, pageShort: 0, solidBar: false });
  });

  it("doesn't stretch a full-screen layer that reaches the bottom by itself", () => {
    // An iPhone with iOS 27: the page is short, what's fixed to the screen isn't.
    expect(readEdges({ page: 59, layer: 0 }, 59)).toEqual({
      short: 0,
      pageShort: 59,
      solidBar: false,
    });
  });
});

describe("the screen's edges inside a creation's frame", () => {
  const insets = { top: 59, right: 0, bottom: 34, left: 0 };
  it('are the same when the frame is the whole screen', () => {
    const box = { top: 0, left: 0, right: 393, bottom: 852 };
    expect(insetsWithin(insets, box, iphone)).toEqual(insets);
  });
  it('are what still reaches into it when it starts below the clock', () => {
    const box = { top: 59, left: 0, right: 393, bottom: 852 };
    expect(insetsWithin(insets, box, iphone)).toEqual({ ...insets, top: 0 });
  });
  it('are nothing in a box in the middle of the page', () => {
    const box = { top: 200, left: 40, right: 340, bottom: 600 };
    expect(insetsWithin(insets, box, iphone)).toEqual({ top: 0, right: 0, bottom: 0, left: 0 });
  });
});

describe('following the edges', () => {
  const root = document.documentElement;
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    Reflect.deleteProperty(navigator, 'standalone');
    root.removeAttribute('style');
  });

  /**
   * An iPhone's home-screen app whose page is this tall, under a clock this deep; a full-screen
   * layer is as tall as the page unless said.
   */
  function phone(height: number, clock: number, layer = height) {
    Object.defineProperty(navigator, 'standalone', { value: true, configurable: true });
    vi.stubGlobal('screen', iphone);
    vi.spyOn(root, 'clientWidth', 'get').mockReturnValue(393);
    vi.spyOn(root, 'clientHeight', 'get').mockReturnValue(height);
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement,
    ) {
      return new DOMRect(0, 0, 0, this.getAttribute('aria-hidden') ? layer : 0);
    });
    const real = window.getComputedStyle.bind(window);
    vi.stubGlobal('getComputedStyle', (el: Element) =>
      el.getAttribute('aria-hidden') ? { paddingTop: `${clock}px` } : real(el),
    );
  }

  it('does nothing outside the home-screen app', () => {
    followScreenEdges()();
    expect(root.dataset.iosApp).toBeUndefined();
    expect(root.style.getPropertyValue('--ats-short')).toBe('');
  });

  it('stretches a page iOS left short, and says how tall it really is', () => {
    phone(793, 59);
    const stop = followScreenEdges();
    expect(root.dataset.iosApp).toBe('');
    expect(root.style.getPropertyValue('--ats-short')).toBe('59px');
    expect(root.style.getPropertyValue('--ats-page-short')).toBe('59px');
    expect(pageHeight()).toBe(852);
    stop();
    expect(root.dataset.iosApp).toBeUndefined();
    expect(pageHeight()).toBe(window.innerHeight);
  });

  it('leaves the layers alone when only the page is short, and still says how tall it is', () => {
    phone(793, 59, 852);
    const stop = followScreenEdges();
    expect(root.style.getPropertyValue('--ats-short')).toBe('0px');
    expect(root.style.getPropertyValue('--ats-page-short')).toBe('59px');
    expect(pageHeight()).toBe(852);
    stop();
    expect(root.style.getPropertyValue('--ats-page-short')).toBe('');
  });

  it('follows a layer that grows while the window stays the same (a space opens)', () => {
    let seen = () => {};
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(cb: () => void) {
          seen = cb;
        }
        observe() {}
        disconnect() {
          seen = () => {};
        }
      },
    );
    phone(793, 59);
    const changed = vi.fn();
    const stop = followScreenEdges();
    const unhear = onEdges(changed);
    expect(root.style.getPropertyValue('--ats-short')).toBe('59px');
    vi.mocked(HTMLElement.prototype.getBoundingClientRect).mockReturnValue(
      new DOMRect(0, 0, 0, 852),
    );
    seen();
    expect(root.style.getPropertyValue('--ats-short')).toBe('0px');
    expect(root.style.getPropertyValue('--ats-page-short')).toBe('59px');
    expect(changed).toHaveBeenCalledTimes(1);
    seen(); // nothing new
    expect(changed).toHaveBeenCalledTimes(1);
    // Pulled down past the top: short for as long as it's held, and nothing moves.
    vi.stubGlobal('scrollY', -30);
    vi.mocked(HTMLElement.prototype.getBoundingClientRect).mockReturnValue(
      new DOMRect(0, 0, 0, 822),
    );
    seen();
    expect(root.style.getPropertyValue('--ats-short')).toBe('0px');
    unhear();
    stop();
  });

  it('leaves an app added with a solid status bar as it was', () => {
    phone(793, 0);
    const stop = followScreenEdges();
    expect(root.style.getPropertyValue('--ats-short')).toBe('0px');
    expect(pageHeight()).toBe(window.innerHeight);
    stop();
  });
});
