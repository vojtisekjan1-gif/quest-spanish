import { describe, expect, it } from "vitest";
import { scriptName } from "./update";

describe("scriptName", () => {
  it("finds the version in the page and in the address of the script", () => {
    expect(scriptName('<script type="module" src="./assets/index-Ab_1-x.js"></script>')).toBe("index-Ab_1-x.js");
    expect(scriptName("https://example.org/quest-spanish/assets/index-Ab_1-x.js")).toBe("index-Ab_1-x.js");
  });

  it("finds nothing in development or in another page", () => {
    expect(scriptName('<script type="module" src="/src/main.ts"></script>')).toBeNull();
  });
});
