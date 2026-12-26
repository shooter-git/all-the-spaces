import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';

it("says so and ends when the browser it needs isn't installed", async () => {
  const dir = await mkdtemp(join(tmpdir(), 'ats-qa-cli-'));
  try {
    await writeFile(join(dir, 'index.html'), '<!doctype html><p>A creation');
    const { code, output } = await new Promise<{ code: unknown; output: string }>((done) => {
      execFile(
        process.execPath,
        [join(import.meta.dirname, '../src/cli.ts'), 'play', dir, join(dir, 'out')],
        { env: { ...process.env, PLAYWRIGHT_BROWSERS_PATH: join(dir, 'none') }, timeout: 25_000 },
        // `code` is null when it had to be stopped: it was still waiting on something.
        (err, stdout, stderr) => done({ code: err ? err.code : 0, output: stdout + stderr }),
      );
    });
    expect(output).toContain("Executable doesn't exist");
    expect(code).toBe(1);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}, 30_000);
