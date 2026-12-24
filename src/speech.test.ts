import { describe, expect, it } from "vitest";
import { maySpeakSpanish, pickSpanishVoice } from "./speech";

const voice = (lang: string) => ({ lang });

describe("pickSpanishVoice", () => {
  it("prefers the Spanish of Spain", () => {
    expect(pickSpanishVoice([voice("es-MX"), voice("es-ES")])).toEqual(voice("es-ES"));
  });

  it("understands the underscore that Android uses", () => {
    expect(pickSpanishVoice([voice("es_US"), voice("es_ES")])).toEqual(voice("es_ES"));
  });

  it("takes any Spanish voice when there is none from Spain", () => {
    expect(pickSpanishVoice([voice("en-US"), voice("es-MX")])).toEqual(voice("es-MX"));
  });

  it("returns nothing when no voice speaks Spanish", () => {
    expect(pickSpanishVoice([voice("en-US"), voice("cs-CZ")])).toBeUndefined();
    expect(pickSpanishVoice([])).toBeUndefined();
  });

  it("leaves the robotic iPhone voices out", () => {
    const robot = { lang: "es-ES", voiceURI: "com.apple.eloquence.es-ES.Eddy" };
    const normal = { lang: "es-MX", voiceURI: "com.apple.voice.compact.es-MX.Paulina" };
    expect(pickSpanishVoice([robot, normal])).toBe(normal);
    expect(pickSpanishVoice([robot])).toBeUndefined();
  });
});

describe("maySpeakSpanish", () => {
  it("tries it when the phone lists no voices, but not when it lists only other languages", () => {
    expect(maySpeakSpanish([])).toBe(true);
    expect(maySpeakSpanish([voice("cs-CZ"), voice("es-MX")])).toBe(true);
    expect(maySpeakSpanish([voice("cs-CZ")])).toBe(false);
  });
});
