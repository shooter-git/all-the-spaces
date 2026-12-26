// @vitest-environment happy-dom
// The creation runs in an iframe, which happy-dom 21 no longer loads unless asked.
// @vitest-environment-options {"settings":{"enableIframePageLoading":true}}
import { type HostMessage, readHostMessage, wrap } from '@allthespaces/bridge-protocol';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Me } from '../src/lib/api.ts';
import { TryCreation } from '../src/routes/TryCreation.tsx';
import { routes } from './helpers/fakes.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// No live session here: the creation plays alone.
vi.mock('@colyseus/sdk', () => ({
  Client: class {
    auth = { token: '' };
    joinOrCreate() {
      return Promise.reject(new Error('offline'));
    }
    create() {
      return Promise.reject(new Error('offline'));
    }
  },
  getStateCallbacks: () => () => ({}),
}));

const me = {
  user: { id: 'u1', name: 'Ada', email: 'ada@example.test', image: null },
  groups: [],
} as unknown as Me;

let container: HTMLElement;
let root: Root;
beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('trying the live version starts from the real saves and never changes them', async () => {
  const asked = vi.fn();
  const wrote = vi.fn();
  const data = (value: object) => (init?: RequestInit) => {
    if (init?.method === 'PUT') {
      wrote(init.body);
      return { version: 8 };
    }
    return { value, schemaVersion: 1, version: 7 };
  };
  vi.stubGlobal(
    'fetch',
    routes({
      // As the server answers for the version that's live: a trial only when asked for one.
      '/api/creations/c1/open': (init) => {
        const body = JSON.parse(String(init?.body));
        asked(body);
        return {
          creation: {
            id: 'c1',
            title: 'Marbles',
            version: 66,
            versionId: body.versionId,
            protocolVersion: 1,
            defaultMode: 'shared',
            saveVersion: 1,
          },
          trial: body.trial === true,
          url: 'about:blank',
          playOrigin: 'http://play.test.localhost',
          ticket: 'ticket',
        };
      },
      '/api/creations/c1/data/personal/progress': data({ money: 1499 }),
      '/api/creations/c1/data/shared/records': data({ best: 'Grace' }),
    }),
  );
  await act(async () =>
    root.render(
      <MemoryRouter initialEntries={['/space/s1/creations/c1/try/v66']}>
        <Routes>
          <Route
            path="/space/:spaceId/creations/:creationId/try/:versionId"
            element={<TryCreation me={me} />}
          />
        </Routes>
      </MemoryRouter>,
    ),
  );
  expect(asked).toHaveBeenCalledWith({ mode: 'solo', versionId: 'v66', trial: true });
  act(() => (container.querySelector('.creation-menu-button') as HTMLElement).click());
  expect(container.textContent).toContain('Trying version 66');
  expect(container.textContent).toContain('Nothing here is saved');

  const heard: HostMessage[] = [];
  const frame = container.querySelector('iframe') as HTMLIFrameElement;
  vi.spyOn(frame.contentWindow as Window, 'postMessage').mockImplementation((d: unknown) => {
    const m = readHostMessage(d);
    if (m) heard.push(m);
  });
  const say = (msg: object) =>
    act(async () => {
      window.dispatchEvent(
        new MessageEvent('message', {
          data: wrap(msg),
          origin: 'null',
          source: frame.contentWindow,
        }),
      );
    });
  const value = (re: number) => {
    const m = heard.find((h) => h.type === 'result' && h.re === re);
    return m?.type === 'result' && m.ok ? (m.data as { value?: unknown }).value : undefined;
  };
  await say({ type: 'hello', sdkVersion: '1.0.0', saveVersion: 1 });
  let id = 0;
  for (const [scope, key, real, changed] of [
    ['personal', 'progress', { money: 1499 }, { money: 1339 }],
    ['shared', 'records', { best: 'Grace' }, { best: 'Ada' }],
  ] as const) {
    await say({ type: 'save:get', id: ++id, scope, key });
    expect(value(id)).toEqual(real);
    await say({
      type: 'save:set',
      id: ++id,
      scope,
      key,
      value: changed,
      schemaVersion: 1,
      basedOn: 7,
    });
    // It carries on from what it "saved", which went nowhere.
    await say({ type: 'save:get', id: ++id, scope, key });
    expect(value(id)).toEqual(changed);
  }
  expect(wrote).not.toHaveBeenCalled();
});
