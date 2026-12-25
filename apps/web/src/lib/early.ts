import { api } from './api.ts';

/**
 * Answers the app can ask for before the page that shows them is ready to: while its code is still
 * arriving, or as someone reaches for the button that opens it. And the last answers it had, so a
 * page they come back to is there at once while it asks again. All in memory, for this person on
 * this page only: `forgetAnswers` on signing out.
 */
const FRESH_MS = 10_000;
const early = new Map<string, { at: number; answer: Promise<unknown> }>();
const last = new Map<string, unknown>();

/** Asks now, for a page that's about to want it. Asking twice within a few seconds asks once. */
export function askEarly(path: string): void {
  const asked = early.get(path);
  if (asked && performance.now() - asked.at < FRESH_MS) return;
  const answer = api(path);
  const entry = { at: performance.now(), answer };
  early.set(path, entry);
  // A failure is the page's to hear about, by asking for itself.
  answer.catch(() => {
    if (early.get(path) === entry) early.delete(path);
  });
}

/** The answer asked for early, if it's fresh (each is used once); otherwise asks. */
export async function answerTo<T>(path: string): Promise<T> {
  const asked = early.get(path);
  early.delete(path);
  const answer =
    asked && performance.now() - asked.at < FRESH_MS
      ? await asked.answer.catch(() => api(path))
      : await api(path);
  return answer as T;
}

/** As `answerTo`, and kept for `lastAnswer`. */
export async function keptAnswerTo<T>(path: string): Promise<T> {
  const answer = await answerTo<T>(path);
  last.set(path, answer);
  return answer;
}

/** What `keptAnswerTo` last had for this, to show while asking again. */
export const lastAnswer = <T>(path: string): T | null => (last.get(path) as T | undefined) ?? null;

export function forgetAnswers(): void {
  early.clear();
  last.clear();
}
