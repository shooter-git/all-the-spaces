const all = new Set<Map<string, unknown>>();

/** Forgets every recent answer: something changed (see app.ts). */
export function forgetRecent() {
  for (const answers of all) answers.clear();
}

/**
 * Answers shared by requests that arrive together (a place's files, by the hundred): each is looked
 * up by the first to want it, and kept for `ms`. `asked` is whether this one did the looking up.
 */
export function recentAnswers<T>(ms: number) {
  const answers = new Map<string, { at: number; answer: Promise<T> }>();
  all.add(answers);
  return (key: string, look: () => Promise<T>): { asked: boolean; answer: Promise<T> } => {
    const recent = answers.get(key);
    if (recent && Date.now() - recent.at < ms) return { asked: false, answer: recent.answer };
    const answer = look();
    if (answers.size >= 200) answers.clear();
    answers.set(key, { at: Date.now(), answer });
    return { asked: true, answer };
  };
}
