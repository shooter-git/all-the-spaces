// @vitest-environment happy-dom
import { type Envelope, type InitData, wrap } from '@allthespaces/bridge-protocol';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { connect } from '../src/index.ts';

const root = document.documentElement;
const edge = (side: string) => root.style.getPropertyValue(`--portal-safe-${side}`);

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  root.removeAttribute('style');
});

/** The app around the frame: answers hello with this safe area, and keeps what it hears. */
function app(safeArea: InitData['viewport']['safeArea'], answersAfter = 1) {
  const heard: { type: string }[] = [];
  const viewport = {
    width: 393,
    height: 852,
    orientation: 'portrait' as const,
    safeArea,
    dpr: 3,
    touch: true,
  };
  const me = { id: 'u1', name: 'Ada', color: '#3F5B7C' };
  const host = {
    postMessage(data: Envelope<{ type: string }>) {
      heard.push(data.msg);
      if (data.msg.type !== 'hello' || heard.length < answersAfter) return;
      say({
        type: 'init',
        data: {
          protocolVersion: 1,
          creation: { id: 'c1', version: 1, title: 'Marbles' },
          me,
          players: [me],
          session: { id: 's1', mode: 'solo', hostId: me.id },
          tier: 'mid',
          reducedMotion: false,
          locale: 'en-GB',
          viewport,
        },
      });
    },
  };
  const say = (msg: object) =>
    window.dispatchEvent(
      new MessageEvent('message', { data: wrap(msg), source: host as unknown as Window }),
    );
  vi.stubGlobal('parent', host);
  return { heard, say, viewport };
}

describe("the screen's edges, for a creation's CSS", () => {
  it('are what the app says, before connect() is done and whenever they change', async () => {
    const { say, viewport } = app({ top: 59, right: 0, bottom: 34, left: 0 });
    const portal = await connect();
    expect(portal.standalone).toBe(false);
    expect([edge('top'), edge('right'), edge('bottom'), edge('left')]).toEqual([
      '59px',
      '0px',
      '34px',
      '0px',
    ]);
    // Turned on its side.
    const safeArea = { top: 0, right: 59, bottom: 21, left: 59 };
    say({ type: 'viewport', data: { ...viewport, safeArea } });
    expect([edge('top'), edge('right'), edge('bottom'), edge('left')]).toEqual([
      '0px',
      '59px',
      '21px',
      '59px',
    ]);
  });

  it('come from the browser when the page is on its own', async () => {
    const portal = await connect();
    expect(portal.standalone).toBe(true);
    expect(edge('top')).toBe('');
    const css = [...document.querySelectorAll('style')].map((s) => s.textContent).join('');
    expect(css).toContain('--portal-safe-top:env(safe-area-inset-top,0px)');
    expect(portal.viewport.safeArea).toEqual({ top: 0, right: 0, bottom: 0, left: 0 });
  });

  it('keep the touch controls clear of the home indicator', async () => {
    const portal = await connect();
    portal.input.define({ move: 'stick', jump: { button: 'Jump' } });
    portal.input.showTouchControls(true);
    const css = [...document.querySelectorAll('style')]
      .map((s) => s.textContent ?? '')
      .find((s) => s.includes('.ats-touch-stick'));
    expect(css).toContain('var(--portal-safe-bottom,0px)');
    // Always 0 inside the app's frame.
    expect(css).not.toContain('env(');
  });
});

describe('an app slow to answer', () => {
  const none = { top: 0, right: 0, bottom: 0, left: 0 };
  afterEach(() => vi.useRealTimers());

  it("is waited for in a frame like the app's (a slow phone, a big place closing)", async () => {
    vi.useFakeTimers();
    vi.stubGlobal('origin', 'null');
    // Its answer comes to the 20th hello, about 6 s in.
    const { heard } = app(none, 20);
    const connecting = connect();
    await vi.advanceTimersByTimeAsync(7000);
    expect((await connecting).standalone).toBe(false);
    expect(heard).toHaveLength(20);
  });

  it("isn't waited for as long in any other frame, where there may be no app at all", async () => {
    vi.useFakeTimers();
    app(none, Number.POSITIVE_INFINITY);
    const connecting = connect();
    await vi.advanceTimersByTimeAsync(2000);
    expect((await connecting).standalone).toBe(true);
  });
});

describe('drawing behind the clock', () => {
  const none = { top: 0, right: 0, bottom: 0, left: 0 };
  it('is asked for in the first message', async () => {
    const { heard } = app(none);
    await connect({ underStatusBar: true });
    expect(heard[0]).toMatchObject({ type: 'hello', underStatusBar: true });
  });
  it("isn't mentioned otherwise", async () => {
    const { heard } = app(none);
    await connect();
    expect(heard[0]).not.toHaveProperty('underStatusBar');
  });
});
