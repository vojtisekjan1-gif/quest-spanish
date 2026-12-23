import { describe, expect, it } from "vitest";
import { WORDS, type Level, type Word } from "./data/words";
import { newCard } from "./srs";
import { SENTENCES_PER_ROUND, buildSentenceRound, isBuildable, isRightOrder, makeTiles, sentenceWords } from "./sentences";

function word(id: string, level: Level = "A1", example = "Mi [casa] es pequeña."): Word {
  return { id, spanish: id, meaning: id, level, example, exampleMeaning: "Věta." };
}

describe("sentenceWords", () => {
  it("drops brackets and punctuation but keeps accents and capitals", () => {
    expect(sentenceWords("¿[Tú] hablas español, señor?")).toEqual(["Tú", "hablas", "español", "señor"]);
  });
});

describe("tiles", () => {
  it("never start in the right order", () => {
    // This rng leaves the shuffle in its original order.
    const tiles = makeTiles("Mi [casa] es pequeña.", () => 0.999);
    expect(isRightOrder(tiles, "Mi [casa] es pequeña.")).toBe(false);
    expect([...tiles].sort()).toEqual(["Mi", "casa", "es", "pequeña"].sort());
  });

  it("start unsolved for every real sentence", () => {
    for (const w of WORDS.filter(isBuildable)) {
      expect(isRightOrder(makeTiles(w.example, () => 0.999), w.example), w.example).toBe(false);
    }
  });

  it("accept repeated words in either place", () => {
    expect(isRightOrder(["No", "sé", "no", "sé"], "No [sé], no sé.")).toBe(true);
  });
});

describe("buildSentenceRound", () => {
  it("puts studied words first, then the start level and up", () => {
    const words = [word("a1"), word("b1", "B1"), word("a2", "A2"), word("known")];
    const round = buildSentenceRound(words, { known: newCard(0) }, "A2");
    expect(round.map((w) => w.id)).toEqual(["known", "a2", "b1"]);
  });

  it("leaves out sentences that are too short or too long", () => {
    const words = [word("short", "A1", "[Hola], Ana."), word("long", "A1", "[Uno] dos tres cuatro cinco seis siete ocho nueve.")];
    expect(buildSentenceRound(words, {})).toEqual([]);
  });

  it("gives a beginner short sentences and longer ones later", () => {
    const long = word("long", "A1", "[Uno] dos tres cuatro cinco seis.");
    const studied = Object.fromEntries(WORDS.slice(0, 60).map((w) => [w.id, newCard(0)]));
    expect(buildSentenceRound([long], {})).toEqual([]);
    expect(buildSentenceRound([long], studied)).toEqual([long]);
  });

  it("fills a round for a new player at every start level", () => {
    for (const level of ["A1", "A2", "B1"] as Level[]) {
      expect(buildSentenceRound(WORDS, {}, level)).toHaveLength(SENTENCES_PER_ROUND);
    }
  });

  it("has enough sentences at every level of the real list", () => {
    for (const level of ["A1", "A2", "B1"]) {
      expect(WORDS.filter((w) => w.level === level && isBuildable(w)).length).toBeGreaterThan(200);
    }
  });
});
