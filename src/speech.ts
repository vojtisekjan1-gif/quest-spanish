// Reads Spanish words aloud with the device's own voices, so the learner hears the
// pronunciation. The browser may lack the feature altogether, which is why every
// access to it is wrapped in try/catch.

const SPAIN = "es-ES";

interface Voice {
  lang: string;
  voiceURI?: string;
}

// Android reports "es_ES", other systems "es-ES".
const normalize = (lang: string) => lang.toLowerCase().replace("_", "-");
const isSpanish = (voice: Voice) => normalize(voice.lang).startsWith("es");

// iPhones list robotic "Eloquence" voices and may leave out the normal one.
const isRobotic = (voice: Voice) => (voice.voiceURI ?? "").includes("eloquence");

// Prefers the Spanish of Spain, then any Spanish voice.
export function pickSpanishVoice<T extends Voice>(voices: T[]): T | undefined {
  const pleasant = voices.filter((v) => isSpanish(v) && !isRobotic(v));
  return pleasant.find((v) => normalize(v.lang) === "es-es") ?? pleasant[0];
}

// Phones may give an empty list although they can speak. Then it is worth trying.
export function maySpeakSpanish(voices: Voice[]): boolean {
  return voices.length === 0 || voices.some(isSpanish);
}

// For the 🔊 button.
export function canSpeak(): boolean {
  try {
    return maySpeakSpanish(speechSynthesis.getVoices());
  } catch {
    return false;
  }
}

// For the listening exercise, which can't be answered without the sound.
export function surelySpeaks(): boolean {
  try {
    return speechSynthesis.getVoices().some(isSpanish);
  } catch {
    return false;
  }
}

// An iPhone in silent mode mutes the voice too. Saying that the page plays media, and
// playing a moment of silence, lets the voice through. Other browsers skip this.
const silence = "silence.wav"; // in public/
let silentPlayer: HTMLAudioElement | undefined;

function unmuteIPhone(): void {
  const { audioSession } = navigator as { audioSession?: { type: string } };
  if (!audioSession) return;
  audioSession.type = "playback";
  silentPlayer ??= new Audio(silence);
  silentPlayer.play().catch(() => {}); // not allowed before the first tap
}

const PAUSE_AFTER_CANCEL_MS = 80; // iPhones drop a word that comes right after cancel()
let current: SpeechSynthesisUtterance | undefined; // kept here, or the browser may throw it away while it speaks
let waiting: ReturnType<typeof setTimeout> | undefined;

function makeUtterance(text: string): SpeechSynthesisUtterance {
  const utterance = new SpeechSynthesisUtterance(text);
  const voice = pickSpanishVoice(speechSynthesis.getVoices());
  if (voice) utterance.voice = voice;
  utterance.lang = voice?.lang ?? SPAIN; // without a voice the phone picks one by the language
  return utterance;
}

export function speak(text: string): void {
  if (!canSpeak()) return;
  try {
    clearTimeout(waiting);
    unmuteIPhone();
    current = makeUtterance(text);
    const start = () => {
      speechSynthesis.resume(); // a phone that was locked can leave the voice paused
      speechSynthesis.speak(current!);
    };
    if (speechSynthesis.speaking || speechSynthesis.pending) {
      speechSynthesis.cancel(); // a new word replaces one still being read
      waiting = setTimeout(start, PAUSE_AFTER_CANCEL_MS);
    } else {
      start(); // at once: a phone allows the first sound only during a tap
    }
  } catch {
    // Reading aloud is a bonus: the app works the same without it.
  }
}

// Browsers load voices in the background, so the first check can come back empty.
export function onVoicesReady(callback: () => void): void {
  try {
    speechSynthesis.onvoiceschanged = callback; // older iPhones lack addEventListener here
  } catch {
    // No speech support: nothing will ever change.
  }
}
