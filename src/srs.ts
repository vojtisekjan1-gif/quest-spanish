// Spaced repetition scheduling based on SM-2.
// Pure functions only: no storage or DOM access, so they are easy to test.

export type Rating = "again" | "hard" | "good" | "easy";

export interface CardState {
  ease: number; // easiness factor, never below MIN_EASE
  interval: number; // days until the next review, half a day after a hard first one
  reps: number; // consecutive successful reviews
  due: number; // epoch ms when the card is next due
}

const DAY_MS = 24 * 60 * 60 * 1000;
const MIN_EASE = 1.3;
const DEFAULT_EASE = 2.5;
// Days after the first success. A hard word comes back sooner than a good one.
const FIRST_INTERVAL = { hard: 0.5, good: 1, easy: 4 };
const SECOND_INTERVAL = 6;
const SECOND_AFTER_HARD = 3; // the second time, when the first one was hard
const HARD_GROWTH = 1.2; // a hard word comes back only a little later than last time

// Map our four buttons onto SM-2's 0-5 quality scale.
const QUALITY: Record<Rating, number> = { again: 0, hard: 3, good: 4, easy: 5 };

export function newCard(now: number): CardState {
  return { ease: DEFAULT_EASE, interval: 0, reps: 0, due: now };
}

// The interval after a right answer, before the extra for "easy".
function nextInterval(card: CardState, rating: "hard" | "good" | "easy", ease: number): number {
  if (card.reps === 0) return FIRST_INTERVAL[rating];
  const grown = Math.round(card.interval * ease);
  if (rating === "hard") return Math.max(Math.floor(card.interval) + 1, Math.round(card.interval * HARD_GROWTH));
  if (card.reps === 1) return Math.max(card.interval < 1 ? SECOND_AFTER_HARD : SECOND_INTERVAL, grown);
  return Math.max(1, grown);
}

export function review(card: CardState, rating: Rating, now: number): CardState {
  // Failed recall: restart the card, due again soon.
  if (rating === "again") {
    return { ease: card.ease, interval: 0, reps: 0, due: now + 10 * 60 * 1000 };
  }

  const q = QUALITY[rating];
  const ease = Math.max(
    MIN_EASE,
    card.ease + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02)),
  );
  const reps = card.reps + 1;

  let interval = nextInterval(card, rating, ease);

  // "Easy" pushes the card a little further out.
  if (rating === "easy" && reps > 1) interval = Math.round(interval * 1.3);

  return { ease, interval, reps, due: now + interval * DAY_MS };
}

export function isDue(card: CardState, now: number): boolean {
  return card.due <= now;
}
