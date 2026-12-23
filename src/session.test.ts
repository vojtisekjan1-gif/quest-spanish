import { describe, expect, it } from "vitest";
import { WORDS } from "./data/words";
import { isComplete, newSession, restoreSession, saveSession } from "./session";

const words = WORDS.slice(0, 3);
const reload = (session: Parameters<typeof saveSession>[0]) =>
  restoreSession(JSON.parse(JSON.stringify(saveSession(session))));

describe("saving a session", () => {
  it("comes back at the same word with the same score", () => {
    const session = { ...newSession(words), index: 1, streak: 1, xp: 10, correct: 1, answers: 2, missed: [words[0]] };
    expect(reload(session)).toEqual(session);
  });

  it("continues after a word that was answered but not left yet", () => {
    expect(reload({ ...newSession(words), index: 1, answered: true })?.index).toBe(2);
  });

  it("does not keep a finished session", () => {
    const last = { ...newSession(words), index: 2 };
    expect(isComplete(last)).toBe(false);
    expect(isComplete({ ...last, answered: true })).toBe(true);
    expect(saveSession({ ...last, answered: true })).toBeNull();
    expect(saveSession(null)).toBeNull();
  });
});

describe("restoring broken data", () => {
  const good = saveSession(newSession(words))!;
  it.each([
    ["nothing", undefined],
    ["an unknown word", { ...good, wordIds: ["a1-9999"] }],
    ["a position past the end", { ...good, index: 3 }],
    ["a position that is not a number", { ...good, index: "1" }],
    ["a missing list", { ...good, missedIds: undefined }],
  ])("gives null for %s", (_name, raw) => {
    expect(restoreSession(raw)).toBeNull();
  });
});
