// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { answerTo, askEarly, forgetAnswers, keptAnswerTo, lastAnswer } from '../src/lib/early.ts';
import { json } from './helpers/fakes.ts';

let asked = 0;
let down = false;
let now = 0;

beforeEach(() => {
  asked = 0;
  down = false;
  now = 1000;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  vi.stubGlobal('fetch', async () => {
    asked++;
    return down ? json({ error: 'down' }, 503) : json({ answer: asked });
  });
  forgetAnswers();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('answers asked for before the page is ready', () => {
  it('asks once for both, and afresh the next time', async () => {
    askEarly('/api/x');
    askEarly('/api/x');
    expect(await answerTo('/api/x')).toEqual({ answer: 1 });
    expect(asked).toBe(1);
    expect(await answerTo('/api/x')).toEqual({ answer: 2 });
  });

  it('asks again when the early answer has gone stale or failed', async () => {
    askEarly('/api/x');
    now += 11_000;
    expect(await answerTo('/api/x')).toEqual({ answer: 2 });

    down = true;
    askEarly('/api/y');
    await vi.waitFor(() => expect(asked).toBe(3));
    down = false;
    expect(await answerTo('/api/y')).toEqual({ answer: 4 });
  });

  it('keeps the last answer to show, until someone signs out', async () => {
    expect(lastAnswer('/api/x')).toBeNull();
    await keptAnswerTo('/api/x');
    expect(lastAnswer('/api/x')).toEqual({ answer: 1 });
    askEarly('/api/x');
    forgetAnswers();
    expect(lastAnswer('/api/x')).toBeNull();
    // Nor is what was on its way for them handed to whoever is next.
    expect(await answerTo('/api/x')).toEqual({ answer: 3 });
  });
});
