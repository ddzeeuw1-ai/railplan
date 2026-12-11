// Your own sets and table setups in this browser, and exporting and importing them as a file.
import { cleanLibrary, emptyLibrary, LIBRARY_KEY, type Library, libraryFile, libraryFromFile, mergeLibrary } from '../library.ts';
import { app } from './context.ts';

let lib: Library = emptyLibrary();
try { lib = cleanLibrary(JSON.parse(localStorage.getItem(LIBRARY_KEY) ?? 'null')); } catch { /* nothing stored */ }
const listeners: (() => void)[] = [];

/** The library as it is now. */
export const library = () => lib;
/** Replaces the library, stores it and redraws whatever shows it. Returns false if storing failed. */
export function setLibrary(next: Library): boolean {
  lib = next;
  let ok = true;
  try { localStorage.setItem(LIBRARY_KEY, JSON.stringify(lib)); } catch { ok = false; app.note = 'Saving failed: this browser\'s storage is full or switched off. Export your sets and tables as a file instead.'; }
  for (const f of listeners) f();
  return ok;
}
/** Called whenever the library changes. */
export const onLibrary = (f: () => void) => { listeners.push(f); };

/** Adds the sets and tables of a file or layout to the library; returns how many were new or updated. */
export function importLibrary(more: Library): number {
  const { lib: next, added } = mergeLibrary(lib, more);
  if (added) setLibrary(next);
  return added;
}

/** Downloads the library as a file. */
export function exportLibrary() {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(libraryFile(lib), null, 1)], { type: 'application/json' }));
  a.download = 'railplan-my-sets-and-tables.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  app.note = `Your ${lib.sets.length} sets and ${lib.tables.length} tables are saved as “${a.download}” in your downloads.`;
}

/** Asks for a file and imports the sets and tables in it (a library export or a layout file). */
export function pickLibraryFile(done: () => void) {
  const input = document.createElement('input');
  input.type = 'file'; input.accept = '.json,application/json';
  input.addEventListener('change', async () => {
    const file = input.files?.[0];
    if (!file) return;
    let found: Library | null = null;
    try { found = libraryFromFile(JSON.parse(await file.text())); } catch { /* not JSON */ }
    if (!found) app.note = `“${file.name}” holds no sets or tables: pick a file exported with “Export sets and tables”, or a layout file.`;
    else {
      const n = importLibrary(found);
      app.note = n ? `${n} sets and tables from “${file.name}” added.` : `Everything in “${file.name}” was already there.`;
    }
    done();
  });
  input.click();
}
