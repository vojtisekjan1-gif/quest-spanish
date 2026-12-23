// The app is a Christmas present for Pavel, so each sentence round holds one sentence
// about him. The page is public: use his first name here and nothing else personal.

import type { Word } from "./data/words";
import { shuffle } from "./util";

export const GIFT_NAME = "Pavel"; // filled in on the welcome screen

// Same rules as in data-sources/: the word in [brackets] is the one explained after answering.
// Ids are saved with an unfinished round, so never reuse one.
function gift(id: string, spanish: string, meaning: string, example: string, exampleMeaning: string): Word {
  return { id, spanish, meaning, level: "A1", example, exampleMeaning };
}

export const CHRISTMAS_SENTENCES: Word[] = [
  gift("gift-01", "el regalo", "dárek", "Este [regalo] es para ti, Pavel.", "Tenhle dárek je pro tebe, Pavle."),
  gift("gift-02", "feliz", "šťastný, veselý", "¡[Feliz] Navidad, Pavel!", "Veselé Vánoce, Pavle!"),
  gift("gift-03", "aprender", "učit se", "Esta Navidad Pavel [aprende] español.", "Tyhle Vánoce se Pavel učí španělsky."),
];

export const PAVEL_SENTENCES: Word[] = [
  gift("gift-04", "hablar", "mluvit", "Pavel [habla] español cada día mejor.", "Pavel mluví španělsky každý den lépe."),
  gift("gift-05", "la cerveza", "pivo", "Pavel pide una [cerveza] muy fría.", "Pavel si objednává hodně studené pivo."),
  gift("gift-06", "el padre", "otec, táta", "Pavel es el mejor [padre] del mundo.", "Pavel je nejlepší táta na světě."),
  gift("gift-07", "entender", "rozumět", "Pavel ya [entiende] casi todo.", "Pavel už rozumí skoro všemu."),
  gift("gift-08", "bailar", "tančit", "Pavel [baila] flamenco en la cocina.", "Pavel tančí flamenco v kuchyni."),
  gift("gift-09", "querer", "mít rád, chtít", "Tu familia te [quiere] mucho, Pavel.", "Tvoje rodina tě má moc ráda, Pavle."),
  gift("gift-10", "el miedo", "strach", "El toro tiene [miedo] de Pavel.", "Býk má strach z Pavla."),
];

export const GIFT_SENTENCES = [...CHRISTMAS_SENTENCES, ...PAVEL_SENTENCES];

export function isGift(word: Word): boolean {
  return GIFT_SENTENCES.includes(word);
}

// From 1 December to 6 January, the Three Kings day, when Spain gives presents.
export function isChristmasTime(date: Date): boolean {
  return date.getMonth() === 11 || (date.getMonth() === 0 && date.getDate() <= 6);
}

const GIFT_POSITION = 2; // the third sentence, so the round starts as usual

// Puts one sentence about Pavel in the round instead of an ordinary one.
export function addGift(round: Word[], date: Date, rng: () => number = Math.random): Word[] {
  if (round.length <= GIFT_POSITION) return round;
  const [present] = shuffle(isChristmasTime(date) ? CHRISTMAS_SENTENCES : PAVEL_SENTENCES, rng);
  return round.map((word, i) => (i === GIFT_POSITION ? present : word));
}
