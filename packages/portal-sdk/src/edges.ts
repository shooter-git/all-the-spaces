import type { Viewport } from '@allthespaces/bridge-protocol';

/*
 * The edges of the screen (the clock, the notch, the home indicator), for a creation's CSS:
 * `--portal-safe-top`, `-right`, `-bottom` and `-left`. Inside the app they're what the app says
 * (a frame can't see them itself: `env(safe-area-inset-*)` is 0 there). On its own, a page that
 * has them from the browser gets those, so the same CSS works in both.
 */

type Edges = Viewport['safeArea'];
const SIDES = ['top', 'right', 'bottom', 'left'] as const;

let styled = false;
/** Gives the page the variables, from the browser for now. */
export function styleEdges() {
  if (styled) return;
  styled = true;
  const style = document.createElement('style');
  style.textContent = `:root{${SIDES.map((s) => `--portal-safe-${s}:env(safe-area-inset-${s},0px)`).join(';')}}`;
  document.head.prepend(style);
}

/** Sets them to what the app says. */
export function setEdges(edges: Edges) {
  for (const s of SIDES)
    document.documentElement.style.setProperty(`--portal-safe-${s}`, `${edges[s]}px`);
}

/** What the browser says they are, in CSS pixels (on its own). */
export function measureEdges(): Edges {
  styleEdges();
  const probe = document.createElement('div');
  probe.style.cssText = `position:fixed;visibility:hidden;padding:${SIDES.map((s) => `var(--portal-safe-${s})`).join(' ')}`;
  document.documentElement.append(probe);
  const css = getComputedStyle(probe);
  const px = (value: string) => Math.round(Number.parseFloat(value) || 0);
  const edges = {
    top: px(css.paddingTop),
    right: px(css.paddingRight),
    bottom: px(css.paddingBottom),
    left: px(css.paddingLeft),
  };
  probe.remove();
  return edges;
}
