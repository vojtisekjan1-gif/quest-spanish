// A lesson or a sentence round in progress: its words, where the player is and the score.
// It can be saved and restored, so a player who closes the app continues where they
// stopped. Pure functions only.

import { WORDS, type Word } from "./data/words";
import { GIFT_SENTENCES } from "./gift";

export interface Session {
  words: Word[];
  index: number; // position of the word on screen
  answered: boolean; // the word on screen is answered and waits for "Další"
  streak: number; // right answers in a row
  xp: number;
  correct: number;
  answers: number;
  missed: Word[]; // shown on the result screen
}

// What goes to localStorage: ids instead of whole words.
export interface SavedSession {
  wordIds: string[];
  index: number; // the first word without an answer
  streak: number;
  xp: number;
  correct: number;
  answers: number;
  missedIds: string[];
}

export function newSession(words: Word[]): Session {
  return { words, index: 0, answered: false, streak: 0, xp: 0, correct: 0, answers: 0, missed: [] };
}

// An answered word counts as done even before the player taps "Další". Otherwise closing
// the app at that moment would ask the same word again and score it twice.
function answeredCount(session: Session): number {
  return session.index + (session.answered ? 1 : 0);
}

export function isComplete(session: Session): boolean {
  return answeredCount(session) >= session.words.length;
}

// A finished session has nothing to come back to, so it is not saved.
export function saveSession(session: Session | null): SavedSession | null {
  if (!session || isComplete(session)) return null;
  return {
    wordIds: session.words.map((w) => w.id),
    index: answeredCount(session),
    streak: session.streak,
    xp: session.xp,
    correct: session.correct,
    answers: session.answers,
    missedIds: session.missed.map((w) => w.id),
  };
}

const WORDS_BY_ID = new Map([...WORDS, ...GIFT_SENTENCES].map((w) => [w.id, w]));

function wordsFromIds(ids: unknown): Word[] | null {
  if (!Array.isArray(ids)) return null;
  const words = ids.map((id) => WORDS_BY_ID.get(id));
  return words.every((w): w is Word => w !== undefined) ? words : null;
}

const isCount = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 0;

// Rebuilds a saved session. Anything broken (or a word that no longer exists) gives null,
// and the player simply starts a new one.
export function restoreSession(raw: unknown): Session | null {
  if (typeof raw !== "object" || raw === null) return null;
  const saved = raw as Partial<SavedSession>;
  const words = wordsFromIds(saved.wordIds);
  const missed = wordsFromIds(saved.missedIds);
  const { index, streak, xp, correct, answers } = saved;
  if (!words || !missed) return null;
  if (!isCount(index) || !isCount(streak) || !isCount(xp) || !isCount(correct) || !isCount(answers)) return null;
  if (index >= words.length) return null;
  return { words, index, answered: false, streak, xp, correct, answers, missed };
}
