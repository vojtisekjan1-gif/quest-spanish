import "./style.css";
import { LEVELS, WORDS, exampleParts, plainExample, type Level, type Word } from "./data/words";
import {
  asksForSpanish,
  pickExercise,
  planLesson,
  repeatLater,
  reviewInLesson,
  skipRepeats,
  type Exercise,
} from "./exercises";
import { newCard, type CardState, type Rating } from "./srs";
import { NEW_PER_SESSION, SESSION_SIZE, battleWords, buildStudyQueue, dueStudyWords } from "./study";
import {
  BADGES,
  DEFAULT_DAILY_GOAL,
  dayKey,
  earnedBadges,
  levelProgress,
  nextStreak,
  xpForAnswer,
  xpForRating,
} from "./gamification";
import {
  MAX_NAME_LENGTH,
  cleanName,
  keepStorage,
  loadProgress,
  parseBackup,
  resetProgress,
  saveProgress,
  type Progress,
} from "./storage";
import { GIFT_NAME, addGift, isChristmasTime, isGift } from "./gift";
import { buildSentenceRound, isRightOrder, makeTiles } from "./sentences";
import {
  ITEM_IDS,
  ITEM_NAMES,
  MAX_HP,
  REST_HP,
  SHOP_PRICES,
  answer,
  answersNeeded,
  buyItem,
  canBuy,
  canUseItem,
  nextQuestion,
  resumeBattle,
  saveFight,
  optionCount,
  practiceGold,
  refreshForDay,
  settleBattle,
  startBattle as beginBattle,
  useItem as applyItem,
  type Battle,
  type ItemId,
} from "./adventure";
import {
  ABILITIES,
  REGIONS,
  isMonsterUnlocked,
  isRegionUnlocked,
  latestUnlockedRegion,
  monsterById,
  regionById,
  regionMonsters,
  regionOf,
  unlockMessages,
  type Monster,
  type Region,
} from "./world";
import {
  BLANK,
  choicesAfterHint,
  isCorrect,
  makeQuestion,
  pickQuestionType,
  type Choice,
  type Question,
  type QuestionType,
} from "./questions";
import { coinSvg, heroSvg, itemSvg, monsterSvg, regionSvg } from "./art";
import { canSync, deletePlayer, loadPlayer, mergeProgress, playerKey, savePlayer } from "./sync";
import { findNewVersion, reloadFor } from "./update";
import { canSpeak, onVoicesReady, speak, surelySpeaks } from "./speech";
import { isComplete, newSession, restoreSession, saveSession, type Session } from "./session";

type View = "home" | "study" | "sentences" | "result" | "more" | "adventure" | "words" | "achievements" | "settings";

// Refresh daily HP as soon as the app loads.
const initial = loadProgress();
initial.adventure = refreshForDay(initial.adventure, null, dayKey(new Date())).adv;

let progress: Progress = initial;
let view: View = "home";
let lesson: Session | null = null; // flashcards in progress
let revealed = false;
let exercise: Exercise = "card"; // what the lesson does with the word on screen
let lessonQuestion: Question | null = null; // for the exercises with answer options
let lessonChoice: string | null = null; // word id of the chosen option
let celebrate: string | null = null;

let result: { session: Session; kind: "study" | "sentences" } | null = null; // for the result screen

// "Build the sentence" round.
let round: Session | null = null;
let tiles: string[] = [];
let picked: number[] = []; // positions in `tiles`, in the order they were tapped

// Adventure battle state (kept in memory; HP and items are saved as they change).
let battleMonster: Monster | null = null;
let battle: Battle | null = null;
let battlePool: Word[] = [];
let battleIndex = 0;
let question: Question | null = null;
let battleChoice: string | null = null; // word id of the option the player picked for this question
let battleReward: string | null = null;
let mapRegion: Region | null = null; // the region open on the map; null means the latest unlocked one

// Makes sure HP is restored once per calendar day, even if the tab stayed open overnight.
function refreshAdventure(): void {
  const result = refreshForDay(progress.adventure, battle, today());
  if (result.adv === progress.adventure) return;
  progress.adventure = result.adv;
  battle = result.battle;
  persist();
}

// Tells screen readers about a result. The live region lives outside the redrawn screen.
// Clearing first and setting on the next tick makes a repeated message read out again.
// Messages sent in the same moment (a hit, the victory and a level-up) are joined into
// one, so a later message never overwrites an earlier one before it is read.
let pendingAnnouncements: string[] = [];

function announce(message: string): void {
  const region = document.getElementById("live");
  if (!region || !message) return;
  pendingAnnouncements.push(message);
  if (pendingAnnouncements.length > 1) return; // already scheduled
  region.textContent = "";
  setTimeout(() => {
    region.textContent = pendingAnnouncements.join(" ");
    pendingAnnouncements = [];
  }, 50);
}

// Shows a short toast and reads it out through the live region.
// If a toast is still showing (say a level-up and a badge on the same card),
// the new message is added to it, so neither one is hidden.
function showToast(message: string): void {
  if (!celebrate) celebrate = message;
  else if (!celebrate.includes(message)) celebrate = `${celebrate} · ${message}`;
  announce(message);
}

const app = document.getElementById("app")!;

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

// Saves everything, including where the player is, so closing the app loses nothing.
function persist(): void {
  progress.lesson = saveSession(lesson);
  progress.sentences = saveSession(round);
  progress.fight = saveFight(battleMonster, battle);
  // Opening the app is not playing: it must not look newer than what another device saved.
  if (!restoring) progress.savedAt = Date.now();
  saveProgress(progress);
  if (!restoring) saveOnlineSoon();
}

// --- Progress on more devices (see sync.ts) ----------------------------------

let restoring = false; // the app is putting saved progress back on screen
let connecting = false; // waiting for the online storage before the game starts
let onlineTimer: ReturnType<typeof setTimeout> | undefined;
let unsaved = false; // something is not in the online storage yet
let asking = false; // "Kdo hraje?" is on screen, although this browser remembers a player
let namedPlayer = false; // a new player gave a name on the welcome screen and picks a level now

function playsOnline(): boolean {
  return canSync() && progress.welcomed && playerKey(progress.name) !== "";
}

// Waits a moment, so a few quick answers make one write.
function saveOnlineSoon(): void {
  if (!playsOnline()) return;
  unsaved = true;
  clearTimeout(onlineTimer);
  onlineTimer = setTimeout(() => void saveOnline(), 1500);
}

// Returns whether the progress is safely online. When it is not, the next answer,
// or the next visit, tries again.
async function saveOnline(): Promise<boolean> {
  clearTimeout(onlineTimer);
  if (!playsOnline()) return false;
  const sent = progress;
  const sentAt = progress.savedAt;
  try {
    const merged = await savePlayer(progress);
    if (progress !== sent) return true; // reset or another player in the meantime
    // The game goes on during the save, so join the result with what happened since.
    unsaved = progress.savedAt !== sentAt;
    const { lesson: _l, sentences: _s, fight: _f, ...rest } = mergeProgress({ ...progress, savedAt: Infinity }, merged);
    Object.assign(progress, rest, { savedAt: progress.savedAt });
    saveProgress(progress);
    return true;
  } catch {
    return false;
  }
}

// Replaces everything on screen with this progress.
function openProgress(loaded: Progress): void {
  clearSessionState();
  progress = loaded;
  progress.adventure = refreshForDay(progress.adventure, null, today()).adv;
  restoreSessions();
  saveProgress(progress);
  view = "home";
}

// Gets what the player did on another device.
async function loadOnline(): Promise<void> {
  if (!playsOnline()) return;
  const before = progress;
  const beforeAt = progress.savedAt;
  try {
    const stored = await loadPlayer(progress.name);
    if (progress !== before || progress.savedAt !== beforeAt) return; // already playing
    if (stored) openProgress(mergeProgress(progress, stored));
    if (!stored || stored.savedAt < progress.savedAt) saveOnlineSoon();
  } catch {
    // Offline: the copy in this browser is enough to play.
  }
}

// The welcome screen asks who plays. A known player continues, a new one picks a level.
async function choosePlayer(name: string): Promise<void> {
  progress.name = cleanName(name);
  if (playerKey(progress.name) === "") {
    namedPlayer = true;
    render();
    return;
  }
  connecting = true;
  render();
  try {
    const stored = await loadPlayer(progress.name);
    if (stored) {
      openProgress({ ...stored, welcomed: true });
      showToast(`Vítej zpátky, ${progress.name}!`);
    }
  } catch {
    showToast("Uložený postup se teď nepodařilo načíst. Připojí se, až půjde internet.");
  }
  namedPlayer = true;
  connecting = false;
  render();
}

// The answer to "Kdo hraje?" when this browser remembers a player. The same name goes on
// where it was. Another name first saves the remembered player online, then takes over.
async function confirmPlayer(typed: string): Promise<void> {
  const name = cleanName(typed);
  if (playerKey(name) === "") {
    showToast("Napiš, kdo hraje.");
    render();
    return;
  }
  if (playerKey(progress.name) === "") progress.name = name; // played without a name until now
  const samePlayer = playerKey(name) === playerKey(progress.name);
  connecting = true;
  render();
  const ready = samePlayer ? await loadOnline().then(() => true) : await saveOnline();
  connecting = false;
  if (!ready) showToast("Hráče teď nejde změnit, protože nejde internet. Zkus to za chvíli.");
  asking = !ready;
  if (ready && !samePlayer) {
    startOver();
    await choosePlayer(name);
    return;
  }
  render();
}

// Nothing changes until another name is confirmed.
function changePlayer(): void {
  asking = true;
  view = "home";
  render();
}

function startOver(): void {
  clearTimeout(onlineTimer);
  unsaved = false;
  progress = resetProgress();
  clearSessionState();
  namedPlayer = false;
  view = "home";
  render();
}

async function deleteProgress(): Promise<void> {
  try {
    if (playsOnline()) await deletePlayer(progress.name);
    startOver();
  } catch {
    showToast("Postup na internetu se teď nepodařilo smazat. Zkus to za chvíli.");
    render();
  }
}

function today(): string {
  return dayKey(new Date());
}

function xpToday(): number {
  return progress.xpToday.day === today() ? progress.xpToday.amount : 0;
}

function addXp(amount: number): void {
  if (amount <= 0) return;
  const before = levelProgress(progress.xp).level;
  progress.xp += amount;
  if (progress.xpToday.day !== today()) progress.xpToday = { day: today(), amount: 0 };
  progress.xpToday.amount += amount;
  const after = levelProgress(progress.xp).level;
  if (after > before) showToast(`Postup na ${after}. úroveň!`);
}

function isMastered(word: Word): boolean {
  return (progress.cards[word.id]?.interval ?? 0) >= 21;
}

function wordStats() {
  const learned = (w: Word) => (progress.cards[w.id]?.reps ?? 0) >= 1;
  return {
    wordsLearned: WORDS.filter(learned).length,
    wordsMastered: WORDS.filter(isMastered).length,
    wordsTotal: WORDS.length,
    streak: progress.streak,
  };
}

function refreshBadges(): void {
  const earned = earnedBadges(wordStats());
  const fresh = earned.filter((id) => !progress.badges.includes(id));
  if (fresh.length) {
    const name = BADGES.find((b) => b.id === fresh[0])!.name;
    showToast(`Nový odznak: ${name}`);
  }
  progress.badges = earned;
}

// --- Study mode -------------------------------------------------------------

function startStudy(): void {
  const words = buildStudyQueue(WORDS, progress.cards, Date.now(), SESSION_SIZE, Math.random, progress.startLevel);
  lesson = words.length > 0 ? newSession(planLesson(words, progress.cards)) : null;
  revealed = false;
  prepareExercise();
  persist();
  view = "study";
  render();
  speakCard();
}

// The flashcard on screen.
function currentCard(): Word | undefined {
  return lesson?.words[lesson.index];
}

// Reads Spanish aloud by itself, unless the player turned that off in the settings.
function autoSpeak(text: string): void {
  if (progress.autoSpeak) speak(text);
}

function speakCard(): void {
  const word = currentCard();
  if (!word) return;
  if (exercise === "listen") speak(word.spanish); // the word is the question, so the setting does not apply
  else if (!asksForSpanish(exercise)) autoSpeak(word.spanish);
}

// Adds one answer to the score of a lesson or a sentence round. The answer that
// completes it also counts the day into the streak.
function countAnswer(session: Session, word: Word, correct: boolean, gained: number): void {
  session.answered = true;
  session.answers++;
  session.xp += gained;
  session.streak = correct ? session.streak + 1 : 0;
  if (correct) session.correct++;
  else if (!session.missed.includes(word)) session.missed.push(word);
  addXp(gained);
  if (isComplete(session)) countDay();
}

function countDay(): void {
  const next = nextStreak({ streak: progress.streak, lastDay: progress.lastDay }, today());
  progress.streak = next.streak;
  progress.lastDay = next.lastDay;
  refreshBadges();
}

// Chooses the exercise for the word on screen, with answer options if it needs them.
function prepareExercise(): void {
  lessonQuestion = null;
  lessonChoice = null;
  const word = currentCard();
  if (!lesson || !word) return;
  exercise = pickExercise(lesson, progress.cards, surelySpeaks());
  if (exercise === "intro" || exercise === "card" || exercise === "reverse") return;
  const type = exercise === "listen" ? "meaning" : exercise;
  lessonQuestion = makeQuestion(type, word, WORDS.filter((w) => w.level === word.level));
}

// A new word nobody could know yet, so the rating only plans it and does not count as
// an answer. It comes again in this lesson, unless the player already knew it well.
function rateNewWord(session: Session, word: Word, rating: Rating): void {
  if (rating === "easy") {
    skipRepeats(session);
    scoreWord(session, word, rating, xpForRating(rating));
    return;
  }
  progress.cards[word.id] = reviewWord(word, rating);
  repeatLater(session);
  session.answered = true;
  session.xp += xpForRating(rating);
  addXp(xpForRating(rating));
}

// The card of this word as it will be after the rating.
function reviewWord(word: Word, rating: Rating): CardState {
  return reviewInLesson(progress.cards[word.id], newCard(Date.now()), rating, Date.now());
}

// Saves how well the word went and counts the answer.
function scoreWord(session: Session, word: Word, rating: Rating, gained: number): void {
  const correct = rating !== "again";
  progress.cards[word.id] = reviewWord(word, rating);
  if (!correct) repeatLater(session);
  countAnswer(session, word, correct, gained);
}

function rate(rating: Rating): void {
  const word = currentCard();
  if (!lesson || !word) return;
  if (exercise === "intro") rateNewWord(lesson, word, rating);
  else scoreWord(lesson, word, rating, xpForRating(rating));
  persist();
  afterAnswer();
}

function answerChoice(wordId: string): void {
  const word = currentCard();
  if (!lesson || !word || !lessonQuestion || lessonChoice) return;
  lessonChoice = wordId;
  const correct = isCorrect(lessonQuestion, wordId);
  scoreWord(lesson, word, correct ? "good" : "again", xpForAnswer(correct, lesson.streak));
  announce(correct ? "Správně!" : `Vedle. Správně je: ${word.spanish}, ${word.meaning}.`);
  persist();
  render();
  autoSpeak(exercise === "blank" ? plainExample(word.example) : word.spanish);
}

function afterAnswer(): void {
  if (!lesson) return;
  revealed = false;
  if (isComplete(lesson)) {
    showResult(lesson, "study");
    return;
  }
  moveOn(lesson);
  prepareExercise();
  render();
  speakCard();
}

function moveOn(session: Session): void {
  session.index++;
  session.answered = false;
}

function showResult(session: Session, kind: "study" | "sentences"): void {
  result = { session, kind };
  if (kind === "study") lesson = null;
  else round = null;
  persist();
  view = "result";
  render();
}

// --- Build the sentence -----------------------------------------------------

function startSentences(): void {
  round = newSession(addGift(buildSentenceRound(WORDS, progress.cards, progress.startLevel), new Date()));
  prepareSentence();
  persist();
  view = "sentences";
  render();
}

function prepareSentence(): void {
  if (!round) return;
  tiles = makeTiles(round.words[round.index].example);
  picked = [];
}

function pickTile(tile: number): void {
  if (!round || round.answered || picked.includes(tile)) return;
  picked.push(tile);
  if (picked.length === tiles.length) checkSentence();
  render();
}

function unpickTile(tile: number): void {
  if (!round || round.answered) return;
  picked = picked.filter((t) => t !== tile);
  render();
}

function sentenceIsRight(word: Word): boolean {
  return isRightOrder(picked.map((t) => tiles[t]), word.example);
}

// Runs by itself once the last word is placed.
function checkSentence(): void {
  if (!round) return;
  const word = round.words[round.index];
  const correct = sentenceIsRight(word);
  countAnswer(round, word, correct, xpForAnswer(correct, round.streak));
  persist();
  announce(correct ? "Správně!" : `Naše věta zní: ${plainExample(word.example)}`);
  autoSpeak(plainExample(word.example));
}

function nextSentence(): void {
  if (!round) return;
  if (isComplete(round)) {
    showResult(round, "sentences");
    return;
  }
  moveOn(round);
  prepareSentence();
  render();
}

// --- Adventure mode ---------------------------------------------------------

function fight(monster: Monster): void {
  refreshAdventure();
  if (progress.adventure.hp <= 0 || !isMonsterUnlocked(monster, progress.adventure.defeated)) return;
  const pool = battleWords(WORDS, progress.cards, regionOf(monster).level);
  // A battle needs at least four different meanings for the answer choices.
  const distinctMeanings = new Set(pool.map((w) => w.meaning)).size;
  if (distinctMeanings < 4) {
    showToast("Na souboj zatím není dost slov.");
    render();
    return;
  }
  battleMonster = monster;
  battle = beginBattle(monster, progress.adventure.hp);
  battlePool = pool;
  battleIndex = 0;
  battleChoice = null;
  battleReward = null;
  question = battleQuestion(monster, battle, battlePool[0]);
  persist();
  render();
}

// Puts back the lesson, the sentence round and the battle that were open last time.
function restoreSessions(): void {
  lesson = restoreSession(progress.lesson);
  prepareExercise();
  round = restoreSession(progress.sentences);
  prepareSentence();

  const saved = progress.fight;
  const monster = saved && monsterById(saved.monsterId);
  if (!saved || !monster) return;
  restoring = true;
  fight(monster);
  if (battle) battle = resumeBattle(monster, battle.playerHp, saved);
  persist();
  restoring = false;
}

// A question of one of the kinds the monster's region asks.
function battleQuestion(monster: Monster, current: Battle, word: Word): Question {
  const type = pickQuestionType(regionOf(monster).questionTypes);
  return makeQuestion(type, word, battlePool, Math.random, optionCount(current));
}

function nextBattleQuestion(): void {
  if (!battle || !battleMonster) return;
  battle = nextQuestion(battle);
  battleChoice = null;
  battleIndex = (battleIndex + 1) % battlePool.length;
  question = battleQuestion(battleMonster, battle, battlePool[battleIndex]);
  render();
}

function answerBattle(wordId: string): void {
  refreshAdventure();
  if (!battle || !battleMonster || !question || battle.over || battle.answered) return;
  const correct = isCorrect(question, wordId);
  battleChoice = wordId;
  battle = answer(battle, correct);
  progress.adventure.hp = battle.playerHp;
  // Announce the hit first, so the victory or defeat message is added after it.
  announce(battle.log);
  if (battle.over) finishBattle();
  else persist();
  render();
}

// Hands the battle result to the rules module, then applies XP and saves.
function finishBattle(): void {
  if (!battle || !battleMonster) return;
  const before = progress.adventure.defeated;
  const result = settleBattle(battle, progress.adventure, battleMonster);
  progress.adventure = result.adv;
  battleReward = result.reward;
  announce(result.reward);
  addXp(result.xp); // may add "Postup na N. úroveň!" after the reward
  const unlocked = unlockMessages(before, result.adv.defeated);
  for (const message of unlocked) showToast(message);
  if (unlocked.length > 0) mapRegion = null; // the map opens on the newest region
  persist();
}

function useItem(id: ItemId): void {
  refreshAdventure();
  if (!battle || battle.over) return;
  const result = applyItem(battle, progress.adventure.items, id);
  if (result.battle === battle) return;
  battle = result.battle;
  progress.adventure = { ...progress.adventure, items: result.items, hp: battle.playerHp };
  persist();
  announce(battle.log);
  render();
}

function buy(id: ItemId): void {
  const after = buyItem(progress.adventure, id);
  if (after === progress.adventure) return;
  progress.adventure = after;
  persist();
  announce(`Koupeno: ${ITEM_NAMES[id]}. Zbývá ${after.gold} zlata.`);
  render();
}

function openRegion(id: string): void {
  const region = regionById(id);
  if (!region || !isRegionUnlocked(region, progress.adventure.defeated)) return;
  mapRegion = region;
  render();
}

function leaveBattle(): void {
  battle = null;
  battleMonster = null;
  question = null;
  battleReward = null;
  render();
}

// Clears everything kept in memory for the current visit: study session, battle and toast.
// Used by reset, so nothing from before (like a level-up toast) shows up afterwards.
function clearSessionState(): void {
  lesson = null;
  round = null;
  result = null;
  revealed = false;
  lessonQuestion = null;
  lessonChoice = null;
  celebrate = null;
  battleMonster = null;
  battle = null;
  battlePool = [];
  battleIndex = 0;
  question = null;
  battleChoice = null;
  battleReward = null;
  mapRegion = null;
}

function setView(v: View): void {
  if (v === "study" && !lesson) {
    startStudy();
    return;
  }
  if (v === "sentences" && !round) {
    startSentences();
    return;
  }
  view = v;
  if (v === "adventure") refreshAdventure();
  render();
}

// --- Rendering --------------------------------------------------------------

function header(): string {
  const { level, into, span } = levelProgress(progress.xp);
  const pct = Math.round((into / span) * 100);
  return `
    <header class="top">
      <div class="brand">Quest Spanish</div>
      <div class="stats">
        <span title="Dny v řadě">🔥 ${progress.streak}</span>
        <span title="Herní úroveň">⭐ ${level}. úroveň</span>
        <div class="xpbar"><div style="width:${pct}%"></div></div>
      </div>
    </header>`;
}

function nav(): string {
  const items: [View, string, string][] = [
    ["home", "🏠", "Domů"],
    ["study", "🃏", "Slovíčka"],
    ["sentences", "🧩", "Věty"],
    ["adventure", "⚔️", "Výprava"],
    ["more", "☰", "Více"],
  ];
  // The screens under "Více" keep that tab marked.
  const under: Partial<Record<View, View>> = { words: "more", achievements: "more", settings: "more", result: "home" };
  const current = under[view] ?? view;
  return `<nav>${items
    .map(
      ([v, icon, label]) =>
        `<button data-view="${v}" class="${current === v ? "active" : ""}" ${current === v ? `aria-current="page"` : ""}><span class="nav-icon" aria-hidden="true">${icon}</span>${label}</button>`,
    )
    .join("")}</nav>`;
}

function homeView(): string {
  const due = dueStudyWords(WORDS, progress.cards, Date.now(), progress.startLevel);
  const reviews = due.filter((w) => progress.cards[w.id]).length;
  const goal = progress.dailyGoal || DEFAULT_DAILY_GOAL;
  const goalPct = Math.min(100, Math.round((xpToday() / goal) * 100));
  const goalMet = xpToday() >= goal;
  const fighting = battle !== null && !battle.over;
  const levelLines = LEVELS.map((level) => {
    const words = WORDS.filter((w) => w.level === level);
    const learned = words.filter((w) => (progress.cards[w.id]?.reps ?? 0) >= 1).length;
    return `
      <div class="level-line"><span>${LEVEL_NAMES[level]}</span><span class="muted">${learned} z ${words.length}</span></div>
      <div class="goal"><div style="width:${(learned / words.length) * 100}%"></div></div>`;
  }).join("");
  return `
    <section class="card today">
      <h1><span lang="es">¡Hola${progress.name ? `, ${esc(progress.name)}` : ""}!</span></h1>
      ${switchPlayer()}
      <p>${goalMet ? "Dnešní cíl je splněný. Paráda!" : "Stačí pár minut denně."}</p>
      <div class="goal"><div style="width:${goalPct}%"></div></div>
      <p>Dnes ${xpToday()} z ${goal} bodů</p>
    </section>
    <div class="modes">
      ${modeButton("study", "🃏", "Slovíčka", lesson ? `Pokračuj: kartička ${lesson.index + 1} z ${lesson.words.length}.` : studyLabel(Math.min(reviews + Math.min(due.length - reviews, NEW_PER_SESSION), SESSION_SIZE), Math.min(reviews, SESSION_SIZE)), !!lesson)}
      ${modeButton("sentences", "🧩", "Skládání vět", round ? `Pokračuj: věta ${round.index + 1} z ${round.words.length}.` : "Poskládej španělskou větu ze slov.", !!round)}
      ${modeButton("adventure", "⚔️", "Výprava", fighting ? `Pokračuj v souboji: ${esc(battleMonster!.name)}.` : "Porážej příšery správnými odpověďmi.", fighting)}
    </div>
    <section class="card">
      <h2>Naučená slova</h2>
      ${levelLines}
    </section>`;
}

function switchPlayer(): string {
  if (!playsOnline()) return "";
  return `<p class="switch-player">Nejsi ${esc(progress.name)}? <button data-action="change-player">Změnit hráče</button></p>`;
}

const LEVEL_NAMES: Record<Level, string> = { A1: "Začátečník (A1)", A2: "Mírně pokročilý (A2)", B1: "Pokročilý (B1)" };

function studyLabel(total: number, reviews: number): string {
  if (total === 0) return "Teď není co opakovat, vrať se později.";
  return reviews > 0 ? `Dnešní kartičky: ${total}, k opakování ${reviews}.` : `Nová slova: ${total}.`;
}

// `open` marks something the player left unfinished.
function modeButton(target: View, icon: string, title: string, text: string, open = false): string {
  return `<button class="mode${open ? " open" : ""}" data-view="${target}">
    <span class="mode-icon" aria-hidden="true">${icon}</span>
    <span><strong>${title}</strong><span class="mode-text">${text}</span></span></button>`;
}

function nameField(label: string): string {
  return `
      <label>${label}
        <input type="text" id="name" maxlength="${MAX_NAME_LENGTH}" autocomplete="given-name" value="${esc(progress.name || GIFT_NAME)}" />
      </label>`;
}

// The first screen every time the app opens. The last player only confirms the name.
function whoPlaysView(): string {
  return `
    <section class="card today"><h1 lang="es">¡Hola!</h1></section>
    <section class="card">
      ${nameField("Kdo hraje?")}
      <button class="primary" data-action="confirm-player">Hrát</button>
      <p class="muted">Budeš pokračovat tam, kde jsi skončil.</p>
    </section>`;
}

// First visit: a name and a level, in plain words.
function welcomeView(): string {
  const options: [Level, string, string][] = [
    ["A1", "Začínám", "Neumím nic, nebo jen pár slov."],
    ["A2", "Něco už umím", "Základy znám, chci je rozšířit."],
    ["B1", "Domluvím se", "Chci bohatší slovní zásobu."],
  ];
  const playerChoice = `${nameField("Kdo hraje?")}
      <button class="primary" data-action="choose-player">Pokračovat</button>
      <p class="muted">Pod tímhle jménem se ukládá tvůj postup. Napiš ho i na jiném zařízení a budeš pokračovat.</p>`;
  const levelChoice = `<h2>Kolik už umíš španělsky?</h2>
      <div class="modes">${options
        .map(
          ([level, title, text]) =>
            `<button class="mode" data-action="welcome" data-level="${level}"><span><strong>${title}</strong><span class="mode-text">${text}</span></span></button>`,
        )
        .join("")}</div>
      <p class="muted">Úroveň jde kdykoli změnit v nastavení.</p>`;
  const askLevel = !canSync() || namedPlayer;
  return `
    <section class="card today">
      <h1 lang="es">${isChristmasTime(new Date()) ? "🎁 ¡Feliz Navidad, papá!" : "¡Bienvenido, papá!"}</h1>
      <p>Tahle španělština je dárek přímo pro tebe. Budeš se učit hrou: kartičky, skládání vět a souboje s příšerami.</p>
    </section>
    <section class="card">
      ${canSync() ? "" : nameField("Jak ti máme říkat? (nemusíš vyplnit)")}
      ${askLevel ? levelChoice : playerChoice}
    </section>`;
}

function resultView(): string {
  if (!result) return homeView();
  const { session, kind } = result;
  const perfect = session.correct === session.answers; // also when every word was new and easy
  const list = session.missed
    .map((w) =>
      kind === "study"
        ? `<li><strong lang="es">${esc(w.spanish)}</strong><br />${esc(w.meaning)}</li>`
        : `<li><strong lang="es">${esc(plainExample(w.example))}</strong><br />${esc(w.exampleMeaning)}</li>`,
    )
    .join("");
  const again = kind === "study" ? "start" : "start-sentences";
  return `
    <section class="card center">
      <h1 lang="es">${perfect ? "¡Perfecto" : "¡Muy bien"}${progress.name ? `, ${esc(progress.name)}` : ""}!</h1>
      <p class="score">${session.correct} z ${session.answers} správně</p>
      <p>+${session.xp} bodů · 🔥 dní v řadě: ${progress.streak}</p>
      <div class="actions">
        <button class="primary" data-action="${again}">Ještě jednou</button>
        <button data-view="home">Domů</button>
      </div>
    </section>
    ${list ? `<section class="card"><h2>Na tohle se ještě podívej</h2><ul class="missed">${list}</ul></section>` : ""}`;
}

function sentencesView(): string {
  if (!round) return "";
  const word = round.words[round.index];
  const sentenceChecked = round.answered;
  const right = sentenceChecked && sentenceIsRight(word);
  const answerClass = sentenceChecked ? (right ? " correct" : " wrong") : "";
  const placed = picked
    .map((t) => `<button class="tile" data-action="unpick" data-tile="${t}" ${sentenceChecked ? "disabled" : ""}>${esc(tiles[t])}</button>`)
    .join("");
  // A used tile stays in its place, only invisible, so the others don't jump around.
  const bank = tiles
    .map((text, t) => `<button class="tile${picked.includes(t) ? " used" : ""}" data-action="pick" data-tile="${t}" ${picked.includes(t) ? "disabled" : ""}>${esc(text)}</button>`)
    .join("");
  const sentence = plainExample(word.example);
  const feedback = `
    <p class="verdict ${right ? "good" : "bad"}">${right ? "¡Muy bien! Správně." : "Skoro! Naše věta zní:"}</p>
    <p class="sentence" lang="es">${esc(sentence)}</p>
    <p class="muted">${esc(word.spanish)} = ${esc(word.meaning)}</p>
    ${speakButton(sentence)}
    <div><button class="primary" data-action="next-sentence">Další</button></div>`;
  return `
    ${progressLine(round.index, round.words.length)}
    <section class="card center">
      ${isGift(word) ? `<p class="gift">🎁 Věta jen pro tebe</p>` : ""}
      <p class="muted">Přelož do španělštiny. Klepej na slova ve správném pořadí.</p>
      <div class="prompt-meaning">${esc(word.exampleMeaning)}</div>
      <div class="answer-row${answerClass}" lang="es">${placed}</div>
      ${sentenceChecked ? feedback : `<div class="tiles" lang="es">${bank}</div>`}
    </section>`;
}

function progressLine(done: number, total: number): string {
  return `
    <div class="lesson-bar">
      <div class="goal"><div style="width:${(done / total) * 100}%"></div></div>
      <span class="muted">${done + 1} z ${total}</span>
    </div>`;
}

function moreView(): string {
  return `<div class="modes">
    ${modeButton("words", "📖", "Slovník", "Všechna slova a jak ti jdou.")}
    ${modeButton("achievements", "🏅", "Odznaky", "Co už máš a co tě čeká.")}
    ${modeButton("settings", "⚙️", "Nastavení", "Jméno, úroveň, zvuk a záloha.")}
  </div>`;
}

// The sentence with the form of the word marked in it.
function markedSentence(example: string): string {
  const { before, form, after } = exampleParts(example);
  return `<span lang="es">${esc(before)}<strong class="gap">${esc(form)}</strong>${esc(after)}</span>`;
}

// The example sentence and its translation.
function exampleBlock(word: Word): string {
  return `<p class="example">${markedSentence(word.example)} ${speakButton(plainExample(word.example))}</p><p class="muted">${esc(word.exampleMeaning)}</p>`;
}

// The button that reads a Spanish word aloud, on devices with a Spanish voice.
function speakButton(text: string): string {
  if (!canSpeak()) return "";
  return `<button class="speak" data-action="speak" data-text="${esc(text)}" aria-label="Přehrát výslovnost">🔊</button>`;
}

function studyView(): string {
  const word = currentCard();
  if (!lesson || !word) {
    return `<section class="card"><p>Teď není co opakovat. Vrať se později.</p>
      <button data-view="home">Zpět</button></section>`;
  }
  let body: string;
  if (lessonQuestion) body = questionCard(word, lessonQuestion);
  else body = revealed ? flashcardBack(word) : flashcardFront(word);
  return `${progressLine(lesson.index, lesson.words.length)}<section class="card center">${body}</section>`;
}

function spanishHeadword(word: Word): string {
  return `<div class="headword"><span lang="es">${esc(word.spanish)}</span> ${speakButton(word.spanish)}</div>`;
}

function flashcardFront(word: Word): string {
  const [front, ask] =
    exercise === "reverse"
      ? [`<div class="prompt-meaning">${esc(word.meaning)}</div>`, "Jak se to řekne španělsky? Zkus to říct nahlas a pak otoč kartičku."]
      : [spanishHeadword(word), "Víš, co to znamená? Zkus si odpovědět a pak otoč kartičku."];
  return `
    ${exercise === "intro" ? `<p class="gift">✨ Nové slovo</p>` : ""}
    ${front}
    <p class="muted">${ask}</p>
    <div><button class="primary" data-action="reveal">Otočit kartičku</button></div>`;
}

const RATINGS: Rating[] = ["again", "hard", "good", "easy"];
const RATING_NAMES: Record<Rating, string> = { again: "Nevím", hard: "Těžce", good: "Dobře", easy: "Snadno" };

function ratingButton(rating: Rating): string {
  return `<button class="rating ${rating}" data-action="rate" data-rating="${rating}"><strong>${RATING_NAMES[rating]}</strong></button>`;
}

function flashcardBack(word: Word): string {
  return `
    ${spanishHeadword(word)}
    <div class="meaning">${esc(word.meaning)}</div>
    ${exampleBlock(word)}
    <p class="muted">Jak ti to šlo?</p>
    <div class="ratings">${RATINGS.map(ratingButton).join("")}</div>`;
}

// What a lesson question shows above its options. A gap has the Czech sentence with it,
// so the player translates instead of guessing.
function lessonPrompt(word: Word, q: Question, answered: boolean): string {
  if (exercise === "listen" && !answered) {
    return `<p class="muted">Poslouchej. Co to znamená?</p>
      <button class="listen" data-action="speak" data-text="${esc(word.spanish)}">🔊 Přehrát znovu</button>`;
  }
  if (exercise === "blank" && !answered) {
    return `<div class="prompt-meaning">${esc(word.exampleMeaning)}</div>${questionPrompt(q, false)}`;
  }
  return questionPrompt(q, answered);
}

function questionCard(word: Word, q: Question): string {
  const answered = lessonChoice !== null;
  // The gap question already shows its whole sentence with the translation.
  const example = exercise === "blank" ? speakButton(plainExample(word.example)) : exampleBlock(word);
  const after = `
    ${asksForSpanish(exercise) ? `<p class="muted">${esc(word.spanish)} = ${esc(word.meaning)}</p>` : ""}
    ${example}
    <div><button class="primary" data-action="next">Další</button></div>`;
  return `
    ${lessonPrompt(word, q, answered)}
    ${optionButtons(q, q.choices, lessonChoice, answered, "choose")}
    ${answered ? after : ""}`;
}

// The answer options of a question, in lessons and in battles.
function optionButtons(q: Question, choices: Choice[], chosen: string | null, answered: boolean, action: string): string {
  // The options of these two question types are Spanish words, the others Czech meanings.
  const lang = q.type === "spanish" || q.type === "blank" ? ` lang="es"` : "";
  const buttons = choices.map((choice) => {
    let cls = "";
    if (answered && isCorrect(q, choice.wordId)) cls = "correct";
    else if (answered && choice.wordId === chosen) cls = "wrong";
    return `<button class="choice ${cls}" data-action="${action}" data-value="${esc(choice.wordId)}"${lang} ${answered ? "disabled" : ""}>${esc(choice.label)}</button>`;
  });
  return `<div class="choices">${buttons.join("")}</div>`;
}

// Item chips. In a battle they are buttons that are disabled when they can't help now.
function itemsRow(inBattle: boolean): string {
  return `<div class="items">${ITEM_IDS.map((id) => {
    const count = progress.adventure.items[id];
    const label = `${ITEM_NAMES[id]} ×${count}`;
    if (!inBattle) {
      return `<div class="item-chip">${itemSvg(id)}<span>${label}</span></div>`;
    }
    const usable = !!battle && canUseItem(battle, progress.adventure.items, id);
    return `<button class="item-chip" data-action="item" data-item="${id}" ${usable ? "" : "disabled"}>${itemSvg(id)}<span>${label}</span></button>`;
  }).join("")}</div>`;
}

function hpBar(pct: number, enemy = false): string {
  return `<div class="hpbar${enemy ? " enemy" : ""}"><div style="width:${Math.max(0, pct)}%"></div></div>`;
}

function adventureView(): string {
  refreshAdventure();
  if (battleMonster && battle) return battleView(battleMonster, battle);

  const adv = progress.adventure;
  const region = mapRegion ?? latestUnlockedRegion(adv.defeated);
  const heroPct = Math.round((adv.hp / MAX_HP) * 100);

  return `
    <section class="card hero">
      <div class="art">${heroSvg()}</div>
      <div class="hero-info">
        <h2>Tvůj hrdina</h2>
        <p>HP ${adv.hp} / ${MAX_HP}</p>
        ${hpBar(heroPct)}
        <p class="gold">${coinSvg()}<span>Zlato: ${adv.gold}</span></p>
        <p class="muted">HP se každý den doplní. Po prohře odpočíváš na ${REST_HP} HP.</p>
      </div>
    </section>
    ${mapView(region)}
    ${regionMonsters(region).map(monsterCard).join("")}
    <section class="card">
      <h2>Předměty</h2>
      ${itemsRow(false)}
    </section>
    ${shopView()}`;
}

// What each kind of question asks, for the region description and the battle screen.
const QUESTION_KINDS: Record<QuestionType, { short: string; ask: string }> = {
  meaning: { short: "španělsky → česky", ask: "Co to znamená?" },
  spanish: { short: "česky → španělsky", ask: "Které slovo to je?" },
  context: { short: "slovo ve větě", ask: "Co znamená zvýrazněné slovo?" },
  blank: { short: "doplň do věty", ask: "Které slovo patří do mezery?" },
};

// The row of regions. Locked regions say which boss opens them.
function mapView(current: Region): string {
  const defeated = progress.adventure.defeated;
  const stops = REGIONS.map((r, i) => {
    const open = isRegionUnlocked(r, defeated);
    const status = open || i === 0 ? r.level : `🔒 ${monsterById(REGIONS[i - 1].bossId)!.name}`;
    return `
      <button class="map-stop${r === current ? " selected" : ""}" data-action="region" data-id="${r.id}"
        aria-pressed="${r === current}" ${open ? "" : "disabled"}>
        ${regionSvg(r.id)}
        <span class="map-name">${esc(r.name)}</span>
        <span class="map-status">${esc(status)}</span>
      </button>`;
  }).join("");
  const kinds = current.questionTypes.map((t) => QUESTION_KINDS[t].short).join(", ");
  return `
    <section class="card">
      <h2>Mapa světa</h2>
      <div class="map">${stops}</div>
      <p class="muted">${esc(current.name)}: slova ${current.level} · ${esc(kinds)}</p>
    </section>`;
}

function abilityList(m: Monster): string {
  if (m.abilities.length === 0) return "";
  const items = m.abilities
    .map((a) => `<li><strong>${ABILITIES[a].name}</strong>: ${ABILITIES[a].description}</li>`)
    .join("");
  return `<ul class="abilities">${items}</ul>`;
}

function monsterCard(m: Monster): string {
  const adv = progress.adventure;
  const beaten = adv.defeated.includes(m.id);
  const open = isMonsterUnlocked(m, adv.defeated);
  const reward = beaten
    ? `odměna vybrána · +${practiceGold(m)} zlata za cvičný souboj`
    : `+${m.xp} bodů a +${m.gold} zlata za první výhru${m.boss ? " a k tomu předmět" : ""}`;
  const button = open
    ? `<button class="primary" data-action="fight" data-id="${m.id}" ${adv.hp <= 0 ? "disabled" : ""}>${beaten ? "Cvičný souboj" : "Bojovat"}</button>`
    : `<p class="muted">🔒 Nejdřív poraž ostatní soupeře v tomto kraji.</p>`;
  return `
    <section class="card monster-card${open ? "" : " locked"}">
      <div class="art">${monsterSvg(m.id)}</div>
      <div class="monster-info">
        <h3>${esc(m.name)}${beaten ? " ✔" : ""}${m.boss ? ` <span class="tag">Boss</span>` : ""}</h3>
        <p class="muted">Správných odpovědí k výhře: ${answersNeeded(m)} · ${reward}</p>
        ${abilityList(m)}
        ${button}
      </div>
    </section>`;
}

function shopView(): string {
  const adv = progress.adventure;
  const buttons = ITEM_IDS.map((id) => {
    const price = SHOP_PRICES[id];
    return `<button class="item-chip" data-action="buy" data-item="${id}" aria-label="Koupit: ${ITEM_NAMES[id]}, cena ${price} zlata" ${canBuy(adv, id) ? "" : "disabled"}>
      ${itemSvg(id)}<span>${ITEM_NAMES[id]}</span><span class="price">${coinSvg()}${price}</span>
    </button>`;
  }).join("");
  return `
    <section class="card">
      <h2>Obchod</h2>
      <p class="muted">Zlato: ${adv.gold}. Další získáš v soubojích.</p>
      <div class="items">${buttons}</div>
    </section>`;
}

// The example sentence with a gap. After answering, the word fills the gap
// and the translation appears, so the sentence can be read in full.
function blankSentence(q: Question, answered: boolean): string {
  const [before, after = ""] = q.prompt.split(BLANK);
  const gap = answered
    ? `<strong class="gap">${esc(exampleParts(q.word.example).form)}</strong>`
    : `<span class="gap"><span aria-hidden="true">${BLANK}</span><span class="sr-only" lang="cs">mezera</span></span>`;
  const translation = answered ? `<p class="muted">${esc(q.word.exampleMeaning)}</p>` : "";
  return `<p class="sentence" lang="es">${esc(before)}${gap}${esc(after)}</p>${translation}`;
}

// The example sentence with the asked word marked. The translation appears after answering.
function contextSentence(q: Question, answered: boolean): string {
  const translation = answered ? `<p class="muted">${esc(q.word.exampleMeaning)}</p>` : "";
  return `<p class="sentence">${markedSentence(q.prompt)}</p>${translation}`;
}

// What the question shows above its options.
function questionPrompt(q: Question, answered: boolean): string {
  const ask = `<p class="muted">${QUESTION_KINDS[q.type].ask}</p>`;
  if (q.type === "meaning") return `<div class="headword"><span lang="es">${esc(q.prompt)}</span> ${speakButton(q.prompt)}</div>${ask}`;
  if (q.type === "spanish") return `<div class="prompt-meaning">${esc(q.prompt)}</div>${ask}`;
  if (q.type === "context") return `${contextSentence(q, answered)}${ask}`;
  return `${blankSentence(q, answered)}${ask}`;
}

function battleView(m: Monster, b: Battle): string {
  let body: string;
  if (b.over) {
    body = `
      <p class="reward">${esc(battleReward ?? "")}</p>
      <button class="primary" data-action="leave-battle">Zpět na výpravu</button>`;
  } else if (question) {
    const current = question;
    const shown = b.hintShown ? choicesAfterHint(current) : current.choices;
    body = `
      ${questionPrompt(current, b.answered)}
      ${optionButtons(current, shown, battleChoice, b.answered, "battle-choose")}
      ${b.answered ? `<button class="primary" data-action="battle-next">Další otázka</button>` : ""}`;
  } else {
    body = "";
  }

  const tags = m.abilities.map((a) => `<span class="tag">${ABILITIES[a].name}</span>`).join("");
  return `
    <section class="card battle">
      <div class="fighters">
        <div class="fighter">
          <div class="art">${monsterSvg(m.id)}</div>
          <strong>${esc(m.name)}</strong>
          ${tags ? `<div class="tags">${tags}</div>` : ""}
          ${hpBar(Math.round((b.monsterHp / b.monsterMaxHp) * 100), true)}
          <span class="muted">Zbývá ${b.monsterHp} / ${b.monsterMaxHp}${b.armorUp ? " · obrněný" : ""}</span>
        </div>
        <div class="fighter">
          <div class="art">${heroSvg()}</div>
          <strong>Ty</strong>
          ${hpBar(Math.round((b.playerHp / MAX_HP) * 100))}
          <span class="muted">HP ${b.playerHp} / ${MAX_HP}</span>
        </div>
      </div>
      <p class="log">${esc(b.log)}</p>
      ${body}
    </section>
    ${b.over ? "" : `<section class="card"><h2>Předměty</h2>${itemsRow(true)}</section>`}`;
}

// How far along a word is, from its saved card (if any). The result is also a CSS class.
function cardStatus(card: CardState | undefined): "new" | "learning" | "mastered" {
  if (!card) return "new";
  if (card.interval >= 21) return "mastered";
  return card.reps >= 1 ? "learning" : "new";
}

const STATUS_LABELS = { new: "nové", learning: "učím se", mastered: "zvládnuté" };

function wordsView(): string {
  const rows = WORDS.map((w) => {
    const status = cardStatus(progress.cards[w.id]);
    return `<tr><td class="headword-sm" lang="es">${esc(w.spanish)}</td><td>${esc(w.meaning)}</td><td>${w.level}</td><td class="status ${status}">${STATUS_LABELS[status]}</td></tr>`;
  }).join("");
  return `<section class="card"><h2>Slova</h2>
    <table><thead><tr><th>Španělsky</th><th>Česky</th><th>Úroveň</th><th>Stav</th></tr></thead>
    <tbody>${rows}</tbody></table></section>`;
}

function achievementsView(): string {
  const earned = new Set(progress.badges);
  const items = BADGES.map(
    (b) => `<li class="${earned.has(b.id) ? "earned" : "locked"}"><strong>${esc(b.name)}</strong> · ${esc(b.description)}</li>`,
  ).join("");
  return `<section class="card"><h2>Odznaky</h2><ul class="badges">${items}</ul></section>`;
}

function playerSetting(): string {
  return `
    <p>Hraje: <strong>${esc(progress.name || "beze jména")}</strong></p>
    <p class="muted">${playsOnline() ? "Na jiném zařízení napiš stejné jméno a budeš pokračovat tam, kde jsi teď." : "Se jménem by šlo pokračovat i na jiném zařízení."}</p>
    <button data-action="change-player">Změnit hráče</button>`;
}

function soundTest(): string {
  return `
    <button data-action="speak" data-text="¡Hola! ¿Qué tal?">🔊 Vyzkoušet zvuk</button>
    <p class="muted">Nic neslyšíš? Přidej hlasitost a na iPhonu vypni tichý režim.</p>`;
}

function settingsView(): string {
  const levelOptions = LEVELS.map(
    (level) => `<option value="${level}" ${level === progress.startLevel ? "selected" : ""}>${level}</option>`,
  ).join("");
  return `
    <section class="card">
      <h2>Nastavení</h2>
      ${canSync() ? playerSetting() : `<label>Jméno
        <input type="text" id="name" maxlength="${MAX_NAME_LENGTH}" value="${esc(progress.name)}" />
      </label>`}
      <label class="check"><input type="checkbox" id="auto-speak" ${progress.autoSpeak ? "checked" : ""} />
        Číst španělštinu nahlas automaticky</label>
      ${canSpeak() ? soundTest() : `<p class="muted">V tomto prohlížeči jsme nenašli španělský hlas, takže zatím nic neuslyšíš.</p>`}
      <label>Denní cíl v bodech
        <input type="number" min="5" max="200" id="goal" value="${progress.dailyGoal}" />
      </label>
      <button data-action="save-goal">Uložit cíl</button>
    </section>
    <section class="card">
      <h2>Začáteční úroveň</h2>
      <label>Nová slova začínají na úrovni
        <select id="start-level">${levelOptions}</select>
      </label>
      <p class="muted">Když umíš A1, vyber A2. Slova, která ses už učil, se opakují dál.</p>
    </section>
    <section class="card">
      <h2>Záloha</h2>
      <p class="muted">${playsOnline() ? "Postup se ukládá na internet pod tvým jménem. Záloha je jen pro jistotu." : "Postup je uložený jen v tomto prohlížeči. Zálohou ho přeneseš do jiného telefonu nebo počítače."}</p>
      <div class="actions">
        <button data-action="backup">Stáhnout zálohu</button>
        <label class="file">Nahrát zálohu<input type="file" id="restore" accept=".json,application/json" /></label>
      </div>
    </section>
    <section class="card">
      <h2>Vymazání</h2>
      <p class="muted">Smaže veškerý postup${playsOnline() ? ", i ten uložený na internetu" : " uložený v tomto prohlížeči"}.</p>
      <button class="danger" data-action="reset">Smazat postup</button>
    </section>
    ${creditsCard()}`;
}

function creditsCard(): string {
  return `
    <section class="card">
      <h2>O slovíčkách</h2>
      <p class="muted">Seznam slov, české překlady a věty sestavil Claude (Anthropic) podle běžné
        slovní zásoby úrovní A1 až B1. Nejde o oficiální seznam Instituto Cervantes. Španělština
        je evropská, ze Španělska.</p>
    </section>`;
}

function celebrationBanner(): string {
  // The toast is only visual. Screen readers hear it once through #live (see showToast),
  // because this element is rebuilt on every redraw and would not be read reliably.
  return celebrate ? `<div class="toast" aria-hidden="true">${esc(celebrate)}</div>` : "";
}

let shownView: View | null = null;

function render(): void {
  updateWhenQuiet();
  if (shownView !== view) window.scrollTo(0, 0); // a new screen starts at the top
  shownView = view;
  if (!progress.welcomed) {
    app.innerHTML = `<header class="top"><div class="brand">Quest Spanish</div></header>${celebrationBanner()}<main>${connecting ? `<section class="card center"><p>Hledám tvůj postup…</p></section>` : welcomeView()}</main>`;
    return;
  }
  if (connecting) {
    app.innerHTML = `<main><section class="card center"><p>Načítám tvůj postup…</p></section></main>`;
    return;
  }
  if (asking) {
    app.innerHTML = `<header class="top"><div class="brand">Quest Spanish</div></header>${celebrationBanner()}<main>${whoPlaysView()}</main>`;
    hideToastLater();
    return;
  }
  const body = {
    home: homeView,
    sentences: sentencesView,
    result: resultView,
    more: moreView,
    study: studyView,
    adventure: adventureView,
    words: wordsView,
    achievements: achievementsView,
    settings: settingsView,
  }[view]();
  app.innerHTML = `${header()}${celebrationBanner()}<main>${body}</main>${nav()}`;
  hideToastLater();
}

// --- New versions of the app (see update.ts) ----------------------------------

const VERSION_CHECK_MS = 5 * 60 * 1000;
let newVersion: string | null = null; // waiting for a moment when a reload disturbs nothing

async function checkVersion(): Promise<void> {
  newVersion = await findNewVersion();
  updateWhenQuiet();
}

// Only on the home screen or "Kdo hraje?", with nothing being typed or saved.
function updateWhenQuiet(): void {
  const typing = document.activeElement?.id === "name";
  if (newVersion && view === "home" && !typing && !connecting && !unsaved) reloadFor(newVersion);
}

function hideToastLater(): void {
  if (!celebrate) return;
  const msg = celebrate;
  setTimeout(() => {
    if (celebrate !== msg) return;
    celebrate = null;
    document.querySelector(".toast")?.remove();
  }, 2500);
}

// --- Events -----------------------------------------------------------------

app.addEventListener("click", (event) => {
  const target = (event.target as HTMLElement).closest<HTMLElement>("[data-view],[data-action]");
  if (!target || (target as HTMLButtonElement).disabled) return;

  if (target.dataset.view) {
    setView(target.dataset.view as View);
    return;
  }

  switch (target.dataset.action) {
    case "start":
      startStudy();
      break;
    case "welcome":
      if (!canSync()) progress.name = cleanName((document.getElementById("name") as HTMLInputElement).value);
      progress.startLevel = target.dataset.level as Level;
      progress.welcomed = true;
      persist();
      keepStorage();
      render();
      break;
    case "start-sentences":
      startSentences();
      break;
    case "pick":
      pickTile(Number(target.dataset.tile));
      break;
    case "unpick":
      unpickTile(Number(target.dataset.tile));
      break;
    case "next-sentence":
      nextSentence();
      break;
    case "backup":
      downloadBackup();
      break;
    case "reveal":
      revealed = true;
      render();
      autoSpeak(plainExample(currentCard()!.example));
      break;
    case "speak":
      speak(target.dataset.text!);
      break;
    case "rate":
      rate(target.dataset.rating as Rating);
      break;
    case "choose":
      answerChoice(target.dataset.value!);
      break;
    case "next":
      afterAnswer();
      break;
    case "fight": {
      const monster = monsterById(target.dataset.id!);
      if (monster) fight(monster);
      break;
    }
    case "region":
      openRegion(target.dataset.id!);
      break;
    case "buy":
      buy(target.dataset.item as ItemId);
      break;
    case "battle-choose":
      answerBattle(target.dataset.value!);
      break;
    case "battle-next":
      nextBattleQuestion();
      break;
    case "item":
      useItem(target.dataset.item as ItemId);
      break;
    case "leave-battle":
      leaveBattle();
      break;
    case "save-goal": {
      const input = document.getElementById("goal") as HTMLInputElement;
      const value = Math.round(Number(input.value));
      if (value >= 5 && value <= 200) {
        progress.dailyGoal = value;
        persist();
        render();
      }
      break;
    }
    case "reset":
      if (confirm("Opravdu smazat veškerý postup?")) void deleteProgress();
      break;
    case "choose-player":
      void choosePlayer((document.getElementById("name") as HTMLInputElement).value);
      break;
    case "confirm-player":
      void confirmPlayer((document.getElementById("name") as HTMLInputElement).value);
      break;
    case "change-player":
      changePlayer();
      break;
  }
});

// Saves the progress as a file the player can move to another device.
function downloadBackup(): void {
  const url = URL.createObjectURL(new Blob([JSON.stringify(progress)], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `quest-spanish-${today()}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function restoreBackup(file: File): Promise<void> {
  const restored = parseBackup(await file.text());
  if (!restored) {
    showToast("Tohle není záloha z Quest Spanish.");
  } else if (confirm("Nahradit postup v tomto prohlížeči zálohou?")) {
    clearSessionState();
    progress = restored;
    restoreSessions();
    persist();
    view = "home";
    showToast("Záloha je nahraná.");
  }
  render();
}

// Enter in the name field works like the button under it.
app.addEventListener("keydown", (event) => {
  if (event.key !== "Enter" || (event.target as HTMLElement).id !== "name") return;
  document.querySelector<HTMLElement>('[data-action="confirm-player"], [data-action="choose-player"]')?.click();
});

app.addEventListener("change", (event) => {
  const target = event.target as HTMLElement;
  if (target.id === "name" && progress.welcomed && !asking) {
    progress.name = cleanName((target as HTMLInputElement).value);
    persist();
  }
  if (target.id === "auto-speak") {
    progress.autoSpeak = (target as HTMLInputElement).checked;
    persist();
  }
  if (target.id === "restore") {
    const file = (target as HTMLInputElement).files?.[0];
    if (file) void restoreBackup(file);
  }
  if (target.id !== "start-level") return;
  progress.startLevel = (target as HTMLSelectElement).value as Level;
  lesson = null; // a session already built would keep the old start level
  round = null;
  persist();
  render();
});

// Skipped on screens with a text field: a redraw would delete what is being typed.
onVoicesReady(() => {
  if (progress.welcomed && !asking && view !== "settings") render();
});
restoreSessions();
asking = canSync() && progress.welcomed;
render();

void checkVersion();
setInterval(() => void checkVersion(), VERSION_CHECK_MS);

// Leaving the page saves what is waiting. Coming back gets what another device did,
// unless something is open on the screen that a change would interrupt.
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") {
    if (unsaved) void saveOnline();
    return;
  }
  void checkVersion();
  if (progress.welcomed && !asking && view === "home" && !unsaved) void loadOnline().then(render);
});
