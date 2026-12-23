import { describe, expect, it } from "vitest";
import { newCard, review } from "./srs";
import { emptyProgress, type Progress } from "./storage";
import { mergeProgress, playerKey } from "./sync";

const made = (overrides: Partial<Progress>): Progress => ({ ...emptyProgress(), name: "Pavel", ...overrides });

describe("playerKey", () => {
  it("ignores case, accents and spaces", () => {
    expect([" Pavel ", "PAVEL", "pavel"].map(playerKey)).toEqual(["pavel", "pavel", "pavel"]);
    expect(playerKey("Jiří Novák")).toBe("jirinovak");
    expect(playerKey("../.#$[]")).toBe("");
  });
});

describe("mergeProgress", () => {
  const once = review(newCard(0), "good", 0);
  const twice = review(once, "good", once.due);

  it("keeps words learned on either device and the later review of a shared one", () => {
    const phone = made({ savedAt: 1, cards: { a: once, b: once } });
    const laptop = made({ savedAt: 2, cards: { b: twice, c: once } });
    for (const merged of [mergeProgress(phone, laptop), mergeProgress(laptop, phone)]) {
      expect(merged.cards).toEqual({ a: once, b: twice, c: once });
    }
  });

  it("never lowers points, badges or beaten monsters", () => {
    const adventure = emptyProgress().adventure;
    const phone = made({ savedAt: 1, xp: 300, badges: ["x"], adventure: { ...adventure, defeated: ["slime"], gold: 5 } });
    const laptop = made({ savedAt: 2, xp: 200, badges: ["y"], adventure: { ...adventure, defeated: ["wolf"], gold: 9 } });
    const merged = mergeProgress(phone, laptop);
    expect(merged.xp).toBe(300);
    expect([...merged.badges].sort()).toEqual(["x", "y"]);
    expect([...merged.adventure.defeated].sort()).toEqual(["slime", "wolf"]);
    expect(merged.adventure.gold).toBe(9);
  });

  it("takes the streak from the device used on the later day", () => {
    const monday = made({ savedAt: 9, lastDay: "2026-12-21", streak: 8 });
    const tuesday = made({ savedAt: 2, lastDay: "2026-12-22", streak: 3 });
    expect(mergeProgress(monday, tuesday)).toMatchObject({ lastDay: "2026-12-22", streak: 3 });
  });
});
