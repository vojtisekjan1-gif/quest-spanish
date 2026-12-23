import { describe, expect, it } from "vitest";
import { WORDS } from "./data/words";
import { asksForSpanish, pickExercise, planLesson, repeatLater, reviewInLesson, skipRepeats, type Exercise } from "./exercises";
import { newSession } from "./session";
import { newCard, review, type CardState } from "./srs";

const [a, b, c] = WORDS;
const NOW = 1_000_000;
const known = review(newCard(NOW), "good", NOW);

describe("planLesson", () => {
  it("brings new words back at the end, but not the known ones", () => {
    expect(planLesson([a, b, c], { [b.id]: known }, () => 0.999)).toEqual([a, b, c, a, c]);
  });
});

describe("pickExercise", () => {
  const at = (index: number, cards: Record<string, CardState>, rng = 0, canListen = true) =>
    pickExercise({ ...newSession([a, b, a, b]), index }, cards, canListen, () => rng);

  it("introduces a new word before asking about it", () => {
    expect(at(0, {})).toBe("intro");
    expect(at(2, {})).toBe("meaning");
    expect(at(3, {})).toBe("spanish");
  });

  it("gives an easy question for a word that was missed", () => {
    const missed = { [b.id]: review(newCard(NOW), "again", NOW) };
    expect(at(1, missed)).toBe("spanish");
  });

  it("takes turns between the two directions and uses every exercise", () => {
    const cards = { [a.id]: known, [b.id]: known };
    const all = new Set<Exercise>();
    for (const rng of [0, 0.4, 0.8]) {
      expect(asksForSpanish(at(0, cards, rng))).toBe(false);
      expect(asksForSpanish(at(1, cards, rng))).toBe(true);
      all.add(at(0, cards, rng)).add(at(1, cards, rng));
    }
    expect(all.size).toBe(6);
  });

  it("does not ask to listen without a Spanish voice", () => {
    expect([0, 0.4, 0.8].map((rng) => at(0, { [a.id]: known }, rng, false))).not.toContain("listen");
  });
});

describe("repeats in a lesson", () => {
  it("brings a word back once, and at most three times in all", () => {
    const lesson = newSession([a, b]);
    repeatLater(lesson);
    repeatLater(lesson);
    expect(lesson.words).toEqual([a, b, a]);
    const tooMany = { ...newSession([a, a, a]), index: 2 };
    repeatLater(tooMany);
    expect(tooMany.words).toHaveLength(3);
  });

  it("drops the repeat of a word the player knows", () => {
    const lesson = newSession([a, b, a, b]);
    skipRepeats(lesson);
    expect(lesson.words).toEqual([a, b, b]);
  });
});

describe("reviewInLesson", () => {
  it("does not schedule a word further after a second right answer on the same day", () => {
    expect(reviewInLesson(known, newCard(NOW), "good", NOW)).toEqual(known);
  });

  it("reviews new, missed and due words as usual", () => {
    const missed = review(newCard(NOW), "again", NOW);
    expect(reviewInLesson(undefined, newCard(NOW), "good", NOW).reps).toBe(1);
    expect(reviewInLesson(missed, newCard(NOW), "good", NOW).reps).toBe(1);
    expect(reviewInLesson(known, newCard(NOW), "good", known.due).reps).toBe(2);
    expect(reviewInLesson(known, newCard(NOW), "again", NOW).reps).toBe(0);
  });
});
