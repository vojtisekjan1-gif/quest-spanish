// "Build the sentence" exercise: the player sees the Czech translation and taps the
// Spanish words in the right order. Pure functions only.

import { LEVELS, plainExample, type Level, type Word } from "./data/words";
import type { CardState } from "./srs";
import { shuffle } from "./util";

export const SENTENCES_PER_ROUND = 8;
const MIN_WORDS = 3;
const MAX_WORDS = 8; // longer sentences are tiring to tap together on a phone
const BEGINNER_MAX_WORDS = 5;
const BEGINNER_UNTIL = 60; // studied words after which longer sentences join in
const NEXT_IN_LIST = 40; // sentences with new words come from the next ones in the word list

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
// then others from the start level up. Beginners get only short sentences.
export function buildSentenceRound(
  words: Word[],
  cards: Record<string, CardState>,
  fromLevel: Level = "A1",
  size: number = SENTENCES_PER_ROUND,
  rng: () => number = Math.random,
): Word[] {
  const longest = Object.keys(cards).length < BEGINNER_UNTIL ? BEGINNER_MAX_WORDS : MAX_WORDS;
  const usable = words.filter((w) => isBuildable(w) && sentenceWords(w.example).length <= longest);
  const studied = shuffle(usable.filter((w) => cards[w.id]), rng);
  const others = LEVELS.slice(LEVELS.indexOf(fromLevel)).flatMap((level) => {
    const unseen = usable.filter((w) => !cards[w.id] && w.level === level);
    return shuffle(unseen.slice(0, NEXT_IN_LIST), rng);
  });
  return [...studied, ...others].slice(0, size);
}
