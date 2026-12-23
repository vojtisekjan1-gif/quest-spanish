import { describe, expect, it } from "vitest";
import { checkExample } from "../scripts/sentence-lib";
import { WORDS } from "./data/words";
import { CHRISTMAS_SENTENCES, GIFT_SENTENCES, PAVEL_SENTENCES, addGift, isChristmasTime, isGift } from "./gift";
import { isBuildable } from "./sentences";
import { newSession, restoreSession, saveSession } from "./session";

describe("sentences about Pavel", () => {
  it("can be built, follow the sentence rules and have their own ids", () => {
    const ids = new Set([...WORDS, ...GIFT_SENTENCES].map((w) => w.id));
    expect(ids.size).toBe(WORDS.length + GIFT_SENTENCES.length);
    for (const w of GIFT_SENTENCES) {
      expect(isBuildable(w), w.example).toBe(true);
      expect(checkExample(w.spanish, w), w.example).toEqual([]);
    }
  });

  it("appear once in a round, Christmas ones only at Christmas", () => {
    const round = WORDS.slice(0, 8);
    const december = addGift(round, new Date(2026, 11, 24));
    const march = addGift(round, new Date(2027, 2, 1));
    expect(december).toHaveLength(8);
    expect(december.filter(isGift)).toHaveLength(1);
    expect(CHRISTMAS_SENTENCES).toContain(december.find(isGift));
    expect(PAVEL_SENTENCES).toContain(march.find(isGift));
  });

  it("survive closing the app in the middle of a round", () => {
    const session = newSession(addGift(WORDS.slice(0, 8), new Date()));
    expect(restoreSession(saveSession(session))).toEqual(session);
  });
});

describe("isChristmasTime", () => {
  it("runs from 1 December to 6 January", () => {
    expect(isChristmasTime(new Date(2026, 10, 30))).toBe(false);
    expect(isChristmasTime(new Date(2026, 11, 1))).toBe(true);
    expect(isChristmasTime(new Date(2027, 0, 6))).toBe(true);
    expect(isChristmasTime(new Date(2027, 0, 7))).toBe(false);
  });
});
