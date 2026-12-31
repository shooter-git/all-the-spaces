import { useSyncExternalStore } from 'react';
import { onTurn } from './turns.ts';

/*
 * The edges of the screen in the home-screen app on an iPhone or iPad. There the page runs up
 * behind the clock (the see-through status bar asked for in index.html), and a creation that asks
 * to can use the whole screen (CreationHost). Everywhere else nothing here does anything.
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

/** An unseen layer as tall as a full-screen one, padded by the screen's insets. */
function measuringLayer(): HTMLElement {
  if (!probe?.isConnected) {
    probe = document.createElement('div');
    probe.setAttribute('aria-hidden', 'true');
    probe.style.cssText =
      'position:fixed;top:0;bottom:0;left:0;width:0;box-sizing:border-box;visibility:hidden;' +
      'pointer-events:none;' +
      'padding:var(--ats-safe-top) var(--ats-safe-right) var(--ats-safe-bottom) var(--ats-safe-left)';
    document.body.append(probe);
  }
  return probe;
}

/**
 * How far the clock, the notch and the home indicator reach into the page, in CSS pixels.
 * Measured on an element: not every browser gives a custom property holding `env()` as a length.
 */
export function screenInsets(): Insets {
  const css = getComputedStyle(measuringLayer());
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
 * (`pageShort`, to be filled). With no inset at the top, the bar really is above it.
 *
 * A full-screen layer (`position: fixed`) can be short as well, or can reach the bottom by itself
 * while the page doesn't, as on an iPhone with iOS 27. So it's measured on its own (`short`):
 * stretched when it needn't be, the bottom of every creation is off the screen.
 */
export function readEdges(missing: { page: number; layer: number }, insetTop: number) {
  const behindClock = insetTop > 0;
  return {
    short: behindClock ? missing.layer : 0,
    pageShort: behindClock ? missing.page : 0,
    solidBar: missing.page > 0 && !behindClock,
  };
}

const WHOLE = { short: 0, pageShort: 0, solidBar: false };
let edges = WHOLE;
let insets = '';
const listeners = new Set<() => void>();
/** Calls `cb` when the edges of the screen change, however late iOS says so. */
export function onEdges(cb: () => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

/**
 * Keeps up with the edges from now on. `--ats-short` stretches full-screen layers, and
 * `--ats-page-short` the page itself (tokens.css).
 */
export function followScreenEdges(): () => void {
  if (!isIosApp()) return () => {};
  const page = document.documentElement;
  page.dataset.iosApp = '';
  const timers = new Set<ReturnType<typeof setTimeout>>();
  const measure = () => {
    // Pulled down past its top, the page and its layers are short only while it's held.
    if (window.scrollY < 0) return;
    const width = page.clientWidth;
    const missing = (height: number) => missingHeight({ width, height }, window.screen);
    const layer = measuringLayer().getBoundingClientRect().height;
    const reach = screenInsets();
    const next = readEdges({ page: missing(page.clientHeight), layer: missing(layer) }, reach.top);
    if (
      next.short === edges.short &&
      next.pageShort === edges.pageShort &&
      next.solidBar === edges.solidBar &&
      insets === JSON.stringify(reach)
    )
      return;
    edges = next;
    insets = JSON.stringify(reach);
    page.style.setProperty('--ats-short', `${next.short}px`);
    page.style.setProperty('--ats-page-short', `${next.pageShort}px`);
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
  // iOS makes a full-screen layer no taller than the document, down to the short page's height: so
  // it grows when a space or a creation opens over a short page, and the window doesn't change.
  // Its whole box and what's inside the insets, one observer each: either can change alone.
  const watching = (['border-box', 'content-box'] as const).flatMap((box) => {
    if (typeof ResizeObserver === 'undefined') return [];
    const watch = new ResizeObserver(measure);
    watch.observe(measuringLayer(), { box });
    return [watch];
  });
  window.addEventListener('resize', measure);
  window.addEventListener('pageshow', settle);
  settle();
  return () => {
    stop();
    for (const watch of watching) watch.disconnect();
    window.removeEventListener('resize', measure);
    window.removeEventListener('pageshow', settle);
    for (const t of timers) clearTimeout(t);
    delete page.dataset.iosApp;
    page.style.removeProperty('--ats-short');
    page.style.removeProperty('--ats-page-short');
    edges = WHOLE;
    insets = '';
  };
}

/** How tall the page really is: the window's height, or with the strip iOS left out of it. */
export const pageHeight = () =>
  edges.pageShort > 0
    ? document.documentElement.clientHeight + edges.pageShort
    : window.innerHeight;

/** This home-screen app was added while the status bar was solid: added again, it wouldn't be. */
export function useSolidBar(): boolean {
  return useSyncExternalStore(onEdges, () => edges.solidBar);
}
