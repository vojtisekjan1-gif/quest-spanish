// Keeps the progress in a small online storage under the player's name, so the same
// player can continue on another device. There is no password: whoever types the name gets
// its progress, so nothing but the first name and the game progress is stored.
// The copy in the browser stays the main one, and the game works the same offline.

import type { CardState } from "./srs";
import { parseBackup, type Progress } from "./storage";

const SYNC_URL: string = import.meta.env.VITE_SYNC_URL ?? "";
const TIMEOUT_MS = 6000;

export function canSync(): boolean {
  return SYNC_URL !== "";
}

// "Pavel", " pavel " and "PAVEL" are the same player. Empty when the name has no letters.
export function playerKey(name: string): string {
  return name
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

function mergeCards(newer: Progress, older: Progress): Record<string, CardState> {
  return { ...older.cards, ...newer.cards };
}

function laterDay(a: Progress, b: Progress): Pick<Progress, "lastDay" | "streak"> {
  const [first, second] = (a.lastDay ?? "") >= (b.lastDay ?? "") ? [a, b] : [b, a];
  const streak = first.lastDay === second.lastDay ? Math.max(a.streak, b.streak) : first.streak;
  return { lastDay: first.lastDay, streak };
}

// Joins the progress of two devices so nothing learned on either is lost. The one saved
// later decides the rest: the open lesson, gold, items and settings.
export function mergeProgress(a: Progress, b: Progress): Progress {
  const [newer, older] = a.savedAt >= b.savedAt ? [a, b] : [b, a];
  const sameDay = newer.xpToday.day === older.xpToday.day;
  return {
    ...newer,
    ...laterDay(newer, older),
    xp: Math.max(newer.xp, older.xp),
    xpToday: sameDay && older.xpToday.amount > newer.xpToday.amount ? older.xpToday : newer.xpToday,
    cards: mergeCards(newer, older),
    badges: [...new Set([...newer.badges, ...older.badges])],
    adventure: {
      ...newer.adventure,
      defeated: [...new Set([...newer.adventure.defeated, ...older.adventure.defeated])],
    },
  };
}

function address(key: string): string {
  return `${SYNC_URL}/players/${key}.json`;
}

// The progress is stored as one text, because the database would drop empty lists.
interface Stored {
  data: string;
}

// Loads a player's progress. `etag` marks this exact version, for a safe write later.
async function load(key: string): Promise<{ progress: Progress | null; etag: string }> {
  const response = await fetch(address(key), {
    headers: { "X-Firebase-ETag": "true" },
    cache: "no-store",
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`Loading failed: ${response.status}`);
  const stored = (await response.json()) as Stored | null;
  return { progress: stored ? parseBackup(stored.data) : null, etag: response.headers.get("ETag") ?? "" };
}

// Null when the player is new. Throws when the storage can't be reached.
export async function loadPlayer(name: string): Promise<Progress | null> {
  return (await load(playerKey(name))).progress;
}

const MAX_TRIES = 3;

// Saves the progress joined with what is already stored, and returns the result.
// If another device writes in between, the storage refuses (412) and we join again.
export async function savePlayer(progress: Progress): Promise<Progress> {
  const key = playerKey(progress.name);
  for (let attempt = 0; attempt < MAX_TRIES; attempt++) {
    const { progress: stored, etag } = await load(key);
    const merged = stored ? mergeProgress(progress, stored) : progress;
    const response = await fetch(address(key), {
      method: "PUT",
      headers: { "if-match": etag },
      body: JSON.stringify({ data: JSON.stringify(merged) } satisfies Stored),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (response.ok) return merged;
    if (response.status !== 412) throw new Error(`Saving failed: ${response.status}`);
  }
  throw new Error("Saving failed: another device keeps writing");
}

export async function deletePlayer(name: string): Promise<void> {
  const response = await fetch(address(playerKey(name)), { method: "DELETE", signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!response.ok) throw new Error(`Deleting failed: ${response.status}`);
}
