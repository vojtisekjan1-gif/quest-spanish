// What a lesson does with each word: introduce it, or practise it in one of several ways,
// half of them from Spanish to Czech and half from Czech to Spanish. Pure functions only.

import type { Word } from "./data/words";
import type { Session } from "./session";
import { isDue, review, type CardState, type Rating } from "./srs";
import { shuffle } from "./util";

// - intro:   flashcard with a word never seen before
// - card:    flashcard, Spanish first
// - reverse: flashcard, Czech first
// - meaning: see the Spanish word, pick the Czech one
// - listen:  hear the Spanish word, pick the Czech one (only with a Spanish voice)
// - spanish: see the Czech word, pick the Spanish one
// - blank:   fill the gap in a Spanish sentence, with the Czech translation shown
export type Exercise = "intro" | "card" | "reverse" | "meaning" | "listen" | "spanish" | "blank";

// Flashcards are listed twice, so they come up most often.
const FROM_SPANISH: Exercise[] = ["card", "card", "meaning", "listen"];
const FROM_CZECH: Exercise[] = ["reverse", "reverse", "spanish", "blank"];

// The Spanish of these is the answer, so it must not be shown or read aloud too early.
export function asksForSpanish(exercise: Exercise): boolean {
  return FROM_CZECH.includes(exercise);
}

const MAX_TIMES_IN_LESSON = 3; // a word that is missed again and again waits for the next lesson

// A new word comes twice: first as a flashcard, then practised at the end of the lesson.
export function planLesson(words: Word[], cards: Record<string, CardState>, rng: () => number = Math.random): Word[] {
  return [...words, ...shuffle(words.filter((w) => !cards[w.id]), rng)];
}

export function pickExercise(
  lesson: Session,
  cards: Record<string, CardState>,
  canListen: boolean,
  rng: () => number = Math.random,
): Exercise {
  const word = lesson.words[lesson.index];
  const card = cards[word.id];
  const fromCzech = lesson.index % 2 === 1; // the two directions take turns
  if (!card && !lesson.words.slice(0, lesson.index).includes(word)) return "intro";
  if (!card || card.reps === 0) return fromCzech ? "spanish" : "meaning"; // choosing is easier than recalling
  const pool = fromCzech ? FROM_CZECH : FROM_SPANISH.filter((e) => e !== "listen" || canListen);
  return pool[Math.floor(rng() * pool.length)];
}

function comesLater(lesson: Session, word: Word): boolean {
  return lesson.words.slice(lesson.index + 1).includes(word);
}

// Makes sure the word on screen comes again in this lesson.
export function repeatLater(lesson: Session): void {
  const word = lesson.words[lesson.index];
  const times = lesson.words.filter((w) => w === word).length;
  if (!comesLater(lesson, word) && times < MAX_TIMES_IN_LESSON) lesson.words.push(word);
}

// The player already knows the new word, so it does not come again in this lesson.
export function skipRepeats(lesson: Session): void {
  const word = lesson.words[lesson.index];
  lesson.words = lesson.words.filter((w, i) => i <= lesson.index || w !== word);
}

// Reviews a card like srs.ts does, except that a second right answer on the same day
// does not push the word further away: it was only practice.
export function reviewInLesson(card: CardState | undefined, fresh: CardState, rating: Rating, now: number): CardState {
  if (card && card.reps > 0 && rating !== "again" && !isDue(card, now)) return card;
  return review(card ?? fresh, rating, now);
}
