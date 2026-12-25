import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// Each page loads its own styles, on its own. A class styled only in another page's sheet looks
// right until someone opens this page first. Tests run from apps/web.
const src = resolve(process.cwd(), 'src');
const read = (file: string) => readFileSync(file, 'utf8');

const classesIn = (css: string) =>
  [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/\.([a-zA-Z][\w-]*)/g)].map((m) => m[1] ?? '');

/** The files loaded with this one (not what it loads later, with `import()`). */
function loadedWith(file: string, seen = new Set<string>()): Set<string> {
  if (seen.has(file) || !existsSync(file)) return seen;
  seen.add(file);
  if (file.endsWith('.css')) return seen;
  for (const [, path] of read(file).matchAll(/(?:from|import)\s+'(\.[^']+)'/g))
    if (path) loadedWith(resolve(dirname(file), path), seen);
  return seen;
}

/** Classes a component names in its markup. */
function classesUsed(tsx: string): string[] {
  const found = tsx.matchAll(/className=(?:"([^"]+)"|\{`([^`]+)`\}|\{([^}]+)\})/g);
  return [...found].flatMap(([, plain, template, code]) => {
    const text =
      plain ?? template ?? [...(code ?? '').matchAll(/'([^']+)'/g)].map((m) => m[1]).join(' ');
    return text.split(/[\s${}]+/).filter(Boolean);
  });
}

const sheets = readdirSync(src, { recursive: true, encoding: 'utf8' })
  .filter((f) => f.endsWith('.css'))
  .map((f) => join(src, f));
/** Where each class is styled, among the app's own sheets. */
const styledIn = new Map<string, string[]>();
for (const sheet of sheets)
  for (const name of new Set(classesIn(read(sheet))))
    styledIn.set(name, [...(styledIn.get(name) ?? []), relative(src, sheet)]);
const shared = classesIn(read(resolve(process.cwd(), '../../packages/ui/src/tokens.css')));

/** Brought by a part the page loads later, which is there whenever the class is. */
const LATER = new Set(['creation-rejoin', 'creation-rejoin-actions']);

describe('every page brings its own styles', () => {
  const pages = readdirSync(join(src, 'routes')).filter((f) => f.endsWith('.tsx'));

  it('finds the pages', () => {
    expect(pages.length).toBeGreaterThan(10);
    expect(styledIn.size).toBeGreaterThan(100);
  });

  it.each(pages)('%s', (page) => {
    const files = [...loadedWith(join(src, 'routes', page))];
    const have = new Set(shared);
    for (const sheet of files.filter((f) => f.endsWith('.css')))
      for (const name of classesIn(read(sheet))) have.add(name);
    const missing = files
      .filter((f) => f.endsWith('.tsx'))
      .flatMap((f) =>
        classesUsed(read(f))
          .filter((c) => styledIn.has(c) && !have.has(c) && !LATER.has(c))
          .map(
            (c) => `.${c} in ${relative(src, f)}: styled only in ${styledIn.get(c)?.join(', ')}`,
          ),
      );
    expect(missing).toEqual([]);
  });
});
