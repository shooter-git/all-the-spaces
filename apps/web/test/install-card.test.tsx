// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const phone = vi.hoisted(() => ({ solidBar: true, installed: true }));
vi.mock('../src/lib/pwa.ts', () => ({
  useInstall: () => ({ mode: phone.installed ? 'installed' : 'ios-guide' }),
}));
vi.mock('../src/lib/screen-edges.ts', () => ({ useSolidBar: () => phone.solidBar }));
const { InstallCard } = await import('../src/components/InstallCard.tsx');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLElement;
let root: Root;
beforeEach(() => {
  phone.solidBar = true;
  phone.installed = true;
  localStorage.clear();
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});
const show = () => act(() => root.render(<InstallCard name="The Test House" />));
const button = (words: string) =>
  [...container.querySelectorAll('button')].find((b) => b.textContent?.includes(words));

describe('an iPhone app added while its status bar was solid', () => {
  it('hears once that adding it again lets creations fill the screen', () => {
    show();
    expect(container.textContent).toContain('Creations can fill your whole screen');
    act(() => button('Show me how')?.click());
    expect(container.querySelector('dialog')?.hasAttribute('open')).toBe(true);
    // Safari may still have the app from before kept, with the solid bar.
    expect(container.querySelector('dialog')?.textContent).toMatch(
      /new version is ready, tap Refresh/,
    );
    act(() => button("Don't show this again")?.click());
    expect(container.textContent).toBe('');
    act(() => root.unmount());
    root = createRoot(container);
    show();
    expect(container.textContent).toBe('');
  });

  it('is told nothing when the status bar is already see-through', () => {
    phone.solidBar = false;
    show();
    expect(container.textContent).toBe('');
  });

  it("isn't mixed up with adding the app for the first time", () => {
    phone.installed = false;
    show();
    expect(container.textContent).toContain('Add to your home screen');
    expect(container.textContent).not.toContain('again');
  });
});
