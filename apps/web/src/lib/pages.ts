import { askEarly } from './early.ts';

/*
 * The code of the two pages people open the app at. App.tsx shows them (as it does every page)
 * only once it knows who's here; they're on their way before that.
 */
export const loadHome = () => import('../routes/Home.tsx');
export const loadSpaceView = () => import('../routes/SpaceView.tsx');

const quietly = (loading: Promise<unknown>) => void loading.catch(() => {});

export const manifestPath = (spaceId: string) => `/api/spaces/${spaceId}/manifest`;

/** Starts on the page this address opens, alongside asking who's here. */
export function startOnPage(url: URL): void {
  const space = /^\/space\/([\w-]+)\/?$/.exec(url.pathname)?.[1];
  if (space) {
    quietly(loadSpaceView());
    // Reviewing a version that isn't live yet has a manifest of its own.
    if (!url.searchParams.has('version')) askEarly(manifestPath(space));
  } else if (url.pathname === '/') quietly(loadHome());
}

/** Someone is reaching for a place's Enter: its rooms' list is asked for as the button goes down. */
export function aboutToEnter(spaceId: string): void {
  quietly(loadSpaceView());
  askEarly(manifestPath(spaceId));
}

/** Once Home has settled, the 3D view's code, so going in starts straight away. Not on a metered
 *  or saving connection. */
export function getReadyToEnter(): () => void {
  const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  if (connection?.saveData) return () => {};
  let idle: number | undefined;
  const timer = window.setTimeout(() => {
    if ('requestIdleCallback' in window)
      idle = window.requestIdleCallback(() => quietly(loadSpaceView()), { timeout: 4000 });
    else quietly(loadSpaceView());
  }, 1200);
  return () => {
    window.clearTimeout(timer);
    if (idle !== undefined) window.cancelIdleCallback(idle);
  };
}
