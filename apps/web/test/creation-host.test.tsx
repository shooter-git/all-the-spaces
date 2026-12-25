// @vitest-environment happy-dom
// The creation runs in an iframe, which happy-dom 21 no longer loads unless asked.
// @vitest-environment-options {"settings":{"enableIframePageLoading":true}}
import {
  type HostMessage,
  type Person,
  readHostMessage,
  wrap,
} from '@allthespaces/bridge-protocol';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CreationHost } from '../src/components/CreationHost.tsx';
import type { OpenedCreation } from '../src/lib/creations.ts';
import { json, routes } from './helpers/fakes.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** The live session service, as the Colyseus SDK hands it over. */
const live = vi.hoisted(() => ({
  joins: 0,
  leaves: 0,
  /** The ticket each join was made with. */
  tickets: [] as string[],
  /** The latest room's onLeave: call it to end the session as the server would. */
  lost: null as ((code: number) => void) | null,
}));
vi.mock('@colyseus/sdk', () => {
  const callbacks = () => ({ onAdd() {}, onRemove() {}, onChange() {} });
  return {
    Client: class {
      auth = { token: '' };
      async joinOrCreate() {
        live.joins++;
        live.tickets.push(this.auth.token);
        return {
          roomId: 'session-1',
          state: { players: new Map(), shared: new Map(), hostId: 'u1' },
          onLeave(f: (code: number) => void) {
            live.lost = f;
          },
          onMessage() {},
          send() {},
          leave() {
            live.leaves++;
            return Promise.resolve(4000);
          },
        };
      }
      create(...args: unknown[]) {
        return this.joinOrCreate(...(args as []));
      }
    },
    CloseCode: { CONSENTED: 4000, FAILED_TO_RECONNECT: 4003 },
    getStateCallbacks: () => () => ({
      players: callbacks(),
      shared: callbacks(),
      listen() {},
    }),
  };
});

const opened: OpenedCreation = {
  creation: {
    id: 'c1',
    title: 'Marbles',
    version: 1,
    versionId: 'v1',
    protocolVersion: 1,
    defaultMode: 'solo',
    saveVersion: null,
  },
  trial: false,
  url: 'about:blank',
  playOrigin: 'http://play.test.localhost',
  ticket: 'ticket',
};

let container: HTMLElement;
let root: Root;

beforeEach(() => {
  live.joins = 0;
  live.leaves = 0;
  live.tickets = [];
  live.lost = null;
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
});

function show(embedded: boolean) {
  act(() =>
    root.render(
      <CreationHost
        opened={opened}
        mode="solo"
        me={{ id: 'u1', name: 'Ada', color: '#336699' }}
        tier="mid"
        leaving={false}
        onProgress={() => {}}
        onReady={() => {}}
        onLeft={() => {}}
        onToast={() => {}}
        offline
        embedded={embedded}
      />,
    ),
  );
  return container.querySelector('iframe') as HTMLIFrameElement;
}

/** The creation asks for full screen, as the Portal SDK's requestFullscreen() does. */
function askForFullscreen(frame: HTMLIFrameElement) {
  act(() => {
    window.dispatchEvent(
      new MessageEvent('message', {
        data: wrap({ type: 'request-fullscreen' }),
        origin: 'null',
        source: frame.contentWindow,
      }),
    );
  });
}

describe('a creation going full screen', () => {
  it("can't take the screen itself: its frame isn't allowed to", () => {
    const frame = show(false);
    expect(frame.getAttribute('allow') ?? '').not.toMatch(/fullscreen/);
    expect(frame.hasAttribute('allowfullscreen')).toBe(false);
  });

  it('asks the app, which puts the whole page full screen (its own controls stay on top)', () => {
    const page = vi.fn(() => Promise.resolve());
    document.documentElement.requestFullscreen = page;
    askForFullscreen(show(false));
    expect(page).toHaveBeenCalledOnce();
  });

  it('in the Studio preview, only the preview goes full screen', () => {
    const page = vi.fn(() => Promise.resolve());
    document.documentElement.requestFullscreen = page;
    const frame = show(true);
    const box = frame.parentElement as HTMLElement;
    const preview = vi.fn(() => Promise.resolve());
    box.requestFullscreen = preview;
    askForFullscreen(frame);
    expect(preview).toHaveBeenCalledOnce();
    expect(page).not.toHaveBeenCalled();
  });
});

describe('behind a creation on the whole screen', () => {
  const page = document.documentElement;
  const themeColors = () =>
    [...document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')].map(
      (m) => m.content,
    );
  beforeEach(() => {
    for (const [scheme, colour] of [
      ['light', '#F5F1EE'],
      ['dark', '#1C1B21'],
    ]) {
      const meta = document.createElement('meta');
      meta.name = 'theme-color';
      meta.media = `(prefers-color-scheme: ${scheme})`;
      meta.content = colour as string;
      document.head.append(meta);
    }
  });
  afterEach(() => {
    for (const meta of document.querySelectorAll('meta[name="theme-color"]')) meta.remove();
  });

  /** Shows a creation; `ready()` is it saying it's ready. */
  function open(props: { embedded?: boolean } = {}) {
    const render = (leaving: boolean) =>
      act(() =>
        root.render(
          <CreationHost
            opened={opened}
            mode="solo"
            me={ada}
            tier="mid"
            leaving={leaving}
            onProgress={() => {}}
            onReady={() => {}}
            onLeft={() => {}}
            onToast={() => {}}
            offline
            embedded={props.embedded ?? false}
          />,
        ),
      );
    render(false);
    const frame = container.querySelector('iframe') as HTMLIFrameElement;
    const ready = () =>
      act(() => {
        window.dispatchEvent(
          new MessageEvent('message', {
            data: wrap({ type: 'ready' }),
            origin: 'null',
            source: frame.contentWindow,
          }),
        );
      });
    return { ready, leave: () => render(true) };
  }

  it('turns dark once the creation is ready (the status bar on a phone follows)', () => {
    const { ready } = open();
    expect(page.dataset.creation).toBeUndefined();
    expect(themeColors()).toEqual(['#F5F1EE', '#1C1B21']);
    ready();
    expect(page.dataset.creation).toBe('showing');
    expect(themeColors()).toEqual(['#1C1B21', '#1C1B21']);
  });

  it('is the app again as soon as the person leaves', () => {
    const { ready, leave } = open();
    ready();
    leave();
    expect(page.dataset.creation).toBeUndefined();
    expect(themeColors()).toEqual(['#F5F1EE', '#1C1B21']);
  });

  it('is the app again when the creation goes away', () => {
    const { ready } = open();
    ready();
    act(() => root.render(null));
    expect(page.dataset.creation).toBeUndefined();
    expect(themeColors()).toEqual(['#F5F1EE', '#1C1B21']);
  });

  it('stays as it is around the Studio preview', () => {
    const { ready } = open({ embedded: true });
    ready();
    expect(page.dataset.creation).toBeUndefined();
    expect(themeColors()).toEqual(['#F5F1EE', '#1C1B21']);
  });
});

const ada: Person = { id: 'u1', name: 'Ada', color: '#3F5B7C' };

/** Shows a creation, and collects what the app tells it. */
function play(
  options: {
    me?: Person;
    offline?: boolean;
    mode?: 'solo' | 'shared';
    onOutdated?: () => void;
  } = {},
) {
  const heard: HostMessage[] = [];
  let frame: HTMLIFrameElement | null = null;
  const render = (me: Person) =>
    act(() =>
      root.render(
        <CreationHost
          opened={opened}
          mode={options.mode ?? 'solo'}
          me={me}
          tier="mid"
          leaving={false}
          onProgress={() => {}}
          onReady={() => {}}
          onLeft={() => {}}
          onToast={() => {}}
          {...(options.onOutdated ? { onOutdated: options.onOutdated } : {})}
          offline={options.offline ?? false}
        />,
      ),
    );
  render(options.me ?? ada);
  frame = container.querySelector('iframe') as HTMLIFrameElement;
  vi.spyOn(frame.contentWindow as Window, 'postMessage').mockImplementation((data: unknown) => {
    const m = readHostMessage(data);
    if (m) heard.push(m);
  });
  /** The creation says something, as the Portal SDK would. */
  const say = (msg: object) =>
    act(() => {
      window.dispatchEvent(
        new MessageEvent('message', {
          data: wrap(msg),
          origin: 'null',
          source: frame?.contentWindow,
        }),
      );
    });
  return { heard, say, render };
}

describe('a creation that draws behind the clock', () => {
  const host = () => container.querySelector('.creation-host');
  it('has its frame on the whole screen from hello on, and only if it asked', () => {
    const { say } = play({ offline: true });
    expect(host()?.hasAttribute('data-under-status-bar')).toBe(false);
    say({ type: 'hello', sdkVersion: '0.3.0', underStatusBar: true });
    expect(host()?.hasAttribute('data-under-status-bar')).toBe(true);
    // Another build loaded into the same frame, which doesn't ask.
    say({ type: 'hello', sdkVersion: '0.2.4' });
    expect(host()?.hasAttribute('data-under-status-bar')).toBe(false);
  });

  it('stays in its box in the Studio preview', () => {
    const frame = show(true);
    act(() => {
      window.dispatchEvent(
        new MessageEvent('message', {
          data: wrap({ type: 'hello', sdkVersion: '0.3.0', underStatusBar: true }),
          origin: 'null',
          source: frame.contentWindow,
        }),
      );
    });
    expect(host()?.hasAttribute('data-under-status-bar')).toBe(false);
  });

  it('hears its size again only when it changed', () => {
    const { heard, say } = play({ offline: true });
    const sizes = () => heard.filter((m) => m.type === 'viewport');
    window.dispatchEvent(new Event('resize')); // not listening yet: init will say
    say({ type: 'hello', sdkVersion: '0.3.0' });
    window.dispatchEvent(new Event('resize'));
    expect(sizes()).toHaveLength(0);
    const frame = container.querySelector('iframe') as HTMLIFrameElement;
    vi.spyOn(frame, 'clientWidth', 'get').mockReturnValue(852);
    vi.spyOn(frame, 'clientHeight', 'get').mockReturnValue(393);
    window.dispatchEvent(new Event('resize'));
    expect(sizes()).toMatchObject([
      { data: { width: 852, height: 393, orientation: 'landscape' } },
    ]);
  });
});

describe('who you are, in a creation', () => {
  it('a colour that arrives later reaches the creation without leaving the live session', async () => {
    const { render } = play({ mode: 'shared' });
    await act(async () => {});
    expect(live.joins).toBe(1);
    render({ ...ada, color: '#8A6D3B' });
    await act(async () => {});
    expect(live.joins).toBe(1);
    expect(live.leaves).toBe(0);
  });

  it('playing alone, the creation hears the new colour as a players update, not a new init', () => {
    const { heard, say, render } = play({ offline: true });
    say({ type: 'hello', sdkVersion: '1.0.0' });
    expect(heard.filter((m) => m.type === 'init')).toHaveLength(1);
    render({ ...ada, color: '#8A6D3B' });
    const update = heard.find((m) => m.type === 'players');
    expect(update).toMatchObject({ data: { players: [{ id: 'u1', color: '#8A6D3B' }] } });
    expect(heard.filter((m) => m.type === 'init')).toHaveLength(1);
  });
});

describe('a live session lost', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('tells the creation it is on its own, and joins again with a fresh ticket', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const open = vi.fn(() => ({ ...opened, ticket: 'fresh' }));
    vi.stubGlobal('fetch', routes({ '/api/creations/c1/open': open }));
    const { heard, say } = play({ mode: 'shared' });
    await act(async () => {});
    say({ type: 'hello', sdkVersion: '1.0.0' });
    expect(live.joins).toBe(1);
    // (the server didn't hold a place through the drop, or restarted)
    act(() => live.lost?.(4003));
    expect(heard.filter((m) => m.type === 'players').at(-1)).toMatchObject({
      data: { players: [{ id: 'u1' }], hostId: 'u1' },
    });
    await act(async () => {
      vi.advanceTimersByTime(1000);
    });
    await act(async () => {});
    expect(open).toHaveBeenCalledTimes(1);
    expect(live.joins).toBe(2);
    expect(live.tickets).toEqual(['ticket', 'fresh']);
  });

  it("doesn't join again after leaving on purpose, or from another tab", async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const open = vi.fn(() => ({ ...opened, ticket: 'fresh' }));
    vi.stubGlobal('fetch', routes({ '/api/creations/c1/open': open }));
    play({ mode: 'shared' });
    await act(async () => {});
    act(() => live.lost?.(4000));
    await act(async () => {
      vi.advanceTimersByTime(60_000);
    });
    expect(open).not.toHaveBeenCalled();
    expect(live.joins).toBe(1);
  });
});

describe('the bridge to a creation', () => {
  afterEach(() => vi.unstubAllGlobals());
  /** Lets pending requests (the stubbed server) answer. */
  const settle = () => act(async () => {});
  const result = (heard: HostMessage[], re: number) =>
    heard.find((m) => m.type === 'result' && m.re === re);

  it('answers hello with init: who you are, the session, and this device', async () => {
    const { heard, say } = play({ mode: 'solo' });
    await settle();
    say({ type: 'hello', sdkVersion: '1.0.0' });
    expect(heard.find((m) => m.type === 'init')).toMatchObject({
      data: {
        protocolVersion: 1,
        creation: { id: 'c1', title: 'Marbles' },
        me: { id: 'u1', name: 'Ada' },
        players: [{ id: 'u1' }],
        session: { id: 'session-1', mode: 'solo', hostId: 'u1' },
        tier: 'mid',
      },
    });
  });

  it('reads and writes saves through the server', async () => {
    const put = vi.fn();
    vi.stubGlobal(
      'fetch',
      routes({
        '/api/creations/c1/data/personal/progress': (init) => {
          if (init?.method === 'PUT') {
            put(JSON.parse(String(init.body)));
            return { version: 4 };
          }
          return { value: { level: 3 }, schemaVersion: 1, version: 3 };
        },
      }),
    );
    const { heard, say } = play();
    say({ type: 'hello', sdkVersion: '1.0.0', saveVersion: 1 });
    say({ type: 'save:get', id: 1, scope: 'personal', key: 'progress' });
    await settle();
    expect(result(heard, 1)).toMatchObject({ ok: true, data: { value: { level: 3 }, version: 3 } });
    say({
      type: 'save:set',
      id: 2,
      scope: 'personal',
      key: 'progress',
      value: { level: 4 },
      schemaVersion: 1,
      basedOn: 3,
    });
    await settle();
    expect(put).toHaveBeenCalledWith({ value: { level: 4 }, schemaVersion: 1, basedOn: 3 });
    expect(result(heard, 2)).toMatchObject({ ok: true, data: { version: 4 } });
  });

  it('turns a save someone else got in first into a stale result', async () => {
    vi.stubGlobal(
      'fetch',
      routes({
        '/api/creations/c1/data/shared/board': () =>
          json({ error: 'Someone else saved first.' }, 409),
      }),
    );
    const { heard, say } = play();
    say({ type: 'hello', sdkVersion: '1.0.0' });
    say({
      type: 'save:set',
      id: 7,
      scope: 'shared',
      key: 'board',
      value: [1],
      schemaVersion: 1,
      basedOn: 1,
    });
    await settle();
    expect(result(heard, 7)).toMatchObject({ ok: false, code: 'stale' });
  });

  it('says when saved data comes from a newer version of the creation', async () => {
    const outdated = vi.fn();
    vi.stubGlobal(
      'fetch',
      routes({
        // Saved by version 2's data format; this is version 1.
        '/api/creations/c1/data/personal/progress': () => ({
          value: { level: 9 },
          schemaVersion: 2,
          version: 5,
        }),
        '/api/creations/c1/data/shared/board': () =>
          json({ error: 'Saved by a newer version.', code: 'outdated' }, 409),
      }),
    );
    const { heard, say } = play({ onOutdated: outdated });
    say({ type: 'hello', sdkVersion: '1.0.0', saveVersion: 1 });
    say({ type: 'save:get', id: 1, scope: 'personal', key: 'progress' });
    await settle();
    expect(outdated).toHaveBeenCalledOnce();
    say({
      type: 'save:set',
      id: 2,
      scope: 'shared',
      key: 'board',
      value: [1],
      schemaVersion: 1,
      basedOn: 1,
    });
    await settle();
    expect(outdated).toHaveBeenCalledTimes(2);
    expect(result(heard, 2)).toMatchObject({ ok: false, code: 'stale' });
  });

  it("ignores messages that aren't from its own frame", async () => {
    const { heard } = play({ offline: true });
    act(() => {
      window.dispatchEvent(
        new MessageEvent('message', {
          data: wrap({ type: 'hello', sdkVersion: '1.0.0' }),
          origin: 'null',
          source: window,
        }),
      );
    });
    expect(heard.filter((m) => m.type === 'init')).toHaveLength(0);
  });
});
