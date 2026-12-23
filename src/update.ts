// Finds out whether a newer version of the app is on the web. Browsers may show a saved
// copy of the page for a while, and a page left open would stay old forever.

const TRIED_KEY = "quest-spanish-update"; // the version this tab already reloaded for

// The name of the built script changes with every version: "index-AbC123.js".
export function scriptName(text: string): string | null {
  return /index-[\w-]+\.js/.exec(text)?.[0] ?? null;
}

const RUNNING = scriptName(import.meta.url); // null in development, where nothing is checked

// The newest version on the web when it differs from the running one, otherwise null.
// "reload" also replaces the copy of the page saved in the browser.
export async function findNewVersion(): Promise<string | null> {
  if (!RUNNING) return null;
  try {
    const response = await fetch(location.href.split("#")[0], { cache: "reload" });
    const newest = response.ok ? scriptName(await response.text()) : null;
    return newest === RUNNING ? null : newest;
  } catch {
    return null; // offline: the running version is fine
  }
}

// Reloads the page once for each version, so a page that stays old can't reload forever.
export function reloadFor(version: string): void {
  try {
    if (sessionStorage.getItem(TRIED_KEY) === version) return;
    sessionStorage.setItem(TRIED_KEY, version);
  } catch {
    return;
  }
  location.reload();
}
