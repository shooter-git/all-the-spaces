import { useSyncExternalStore } from 'react';
import { onTurn } from './turns.ts';

/*
 * The edges of the screen in the home-screen app on an iPhone or iPad. There the page runs up
 * behind the clock (the see-through status bar asked for in index.html), so the app draws a dark
 * strip behind it (tokens.css) and a creation that asks to can use the whole screen
 * (CreationHost). Everywhere else nothing here does anything.
 *
 * iOS reads the kind of status bar once, when the app is added to the home screen. An app added
 * before it was see-through keeps a solid bar with the page below it: `solidBar`.
 */

export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

interface Size {
  width: number;
  height: number;
}

/** A page can come out this much shorter than the screen: a status bar, and a little to spare. */
const STATUS_BAR_MAX = 70;

/** Opened from the home screen of an iPhone or iPad (only there does this property exist). */
export function isIosApp(): boolean {
  return (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

let probe: HTMLElement | null = null;

/**
 * How far the clock, the notch and the home indicator reach into the page, in CSS pixels.
 * Measured on an element: not every browser gives a custom property holding `env()` as a length.
 */
export function screenInsets(): Insets {
  if (!probe?.isConnected) {
    probe = document.createElement('div');
    probe.setAttribute('aria-hidden', 'true');
    probe.style.cssText =
      'position:fixed;top:0;left:0;width:0;height:0;visibility:hidden;pointer-events:none;' +
      'padding:var(--ats-safe-top) var(--ats-safe-right) var(--ats-safe-bottom) var(--ats-safe-left)';
    document.body.append(probe);
  }
  const css = getComputedStyle(probe);
  const px = (value: string) => Number.parseFloat(value) || 0;
  return {
    top: px(css.paddingTop),
    right: px(css.paddingRight),
    bottom: px(css.paddingBottom),
    left: px(css.paddingLeft),
  };
}

/** The part of the screen's insets that falls inside a box on the page (a creation's frame). */
export function insetsWithin(insets: Insets, box: Insets, page: Size): Insets {
  const over = (inset: number, away: number) => Math.max(0, Math.round(inset - away));
  return {
    top: over(insets.top, box.top),
    right: over(insets.right, page.width - box.right),
    bottom: over(insets.bottom, page.height - box.bottom),
    left: over(insets.left, box.left),
  };
}

/** How much shorter than the screen a page as wide as it is; 0 when it's more than a status bar. */
export function missingHeight(page: Size, screen: Size): number {
  // iOS gives the size of the screen held upright, however it's held.
  const short = Math.min(screen.width, screen.height);
  const long = Math.max(screen.width, screen.height);
  const [width, height] = page.height >= page.width ? [short, long] : [long, short];
  const missing = height - page.height;
  return Math.abs(page.width - width) < 2 && missing > 0 && missing <= STATUS_BAR_MAX ? missing : 0;
}

/**
 * What a page shorter than the screen means. Behind a see-through status bar it's an iOS fault:
 * the page is laid out as if the bar were above it, which leaves an empty strip at the bottom
 * (`short`, to be filled). With no inset at the top, the bar really is above it.
 */
export function readEdges(missing: number, insetTop: number) {
  return { short: insetTop > 0 ? missing : 0, solidBar: missing > 0 && insetTop === 0 };
}

let edges = { short: 0, solidBar: false };
const listeners = new Set<() => void>();

/** Keeps up with the edges from now on. `--ats-short` stretches full-screen layers (tokens.css). */
export function followScreenEdges(): () => void {
  if (!isIosApp()) return () => {};
  const page = document.documentElement;
  page.dataset.iosApp = '';
  const timers = new Set<ReturnType<typeof setTimeout>>();
  const measure = () => {
    const size = { width: page.clientWidth, height: page.clientHeight };
    const next = readEdges(missingHeight(size, window.screen), screenInsets().top);
    if (next.short === edges.short && next.solidBar === edges.solidBar) return;
    edges = next;
    page.style.setProperty('--ats-short', `${next.short}px`);
    for (const l of listeners) l();
  };
  // A turn (and starting up) can report the new sizes late.
  const settle = () => {
    measure();
    for (const ms of [60, 400, 1500]) {
      const t = setTimeout(() => {
        timers.delete(t);
        measure();
      }, ms);
      timers.add(t);
    }
  };
  const stop = onTurn(settle);
  window.addEventListener('resize', measure);
  window.addEventListener('pageshow', settle);
  settle();
  return () => {
    stop();
    window.removeEventListener('resize', measure);
    window.removeEventListener('pageshow', settle);
    for (const t of timers) clearTimeout(t);
    delete page.dataset.iosApp;
    page.style.removeProperty('--ats-short');
    edges = { short: 0, solidBar: false };
  };
}

/** How tall the page really is: the window's height, and the strip iOS left out of it. */
export const pageHeight = () => window.innerHeight + edges.short;

/** This home-screen app was added while the status bar was solid: added again, it wouldn't be. */
export function useSolidBar(): boolean {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => edges.solidBar,
  );
}
