// "Build the sentence" exercise: the player sees the Czech translation and taps the
// Spanish words in the right order. Pure functions only.

import { LEVELS, plainExample, type Level, type Word } from "./data/words";
import type { CardState } from "./srs";
import { shuffle } from "./util";

export const SENTENCES_PER_ROUND = 8;
const MIN_WORDS = 3;
const MAX_WORDS = 8; // longer sentences are tiring to tap together on a phone

// The words of a sentence without punctuation: "¿Hablas español?" gives ["Hablas", "español"].
// The capital first letter stays on purpose, as a small help with where to start.
export function sentenceWords(example: string): string[] {
  return plainExample(example)
    .split(/\s+/)
    .map((part) => part.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ""))
    .filter(Boolean);
}

export function isBuildable(word: Word): boolean {
  const count = sentenceWords(word.example).length;
  return count >= MIN_WORDS && count <= MAX_WORDS;
}

// The word tiles in random order, never already in the right order.
export function makeTiles(example: string, rng: () => number = Math.random): string[] {
  const words = sentenceWords(example);
  const tiles = shuffle(words, rng);
  return isRightOrder(tiles, example) ? [...tiles.slice(1), tiles[0]] : tiles;
}

export function isRightOrder(picked: string[], example: string): boolean {
  return picked.join(" ") === sentenceWords(example).join(" ");
}

// Sentences for one round: first those with words the player has already studied,
// then others from the start level up.
export function buildSentenceRound(
  words: Word[],
  cards: Record<string, CardState>,
  fromLevel: Level = "A1",
  size: number = SENTENCES_PER_ROUND,
  rng: () => number = Math.random,
): Word[] {
  const usable = words.filter(isBuildable);
  const studied = shuffle(usable.filter((w) => cards[w.id]), rng);
  const others = LEVELS.slice(LEVELS.indexOf(fromLevel)).flatMap((level) =>
    shuffle(usable.filter((w) => !cards[w.id] && w.level === level), rng),
  );
  return [...studied, ...others].slice(0, size);
}
