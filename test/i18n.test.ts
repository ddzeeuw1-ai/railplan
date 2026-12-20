import assert from 'node:assert/strict';
import { test } from 'node:test';
import { check, Translator } from '../src/i18n.ts';
import { LANGUAGES } from '../src/lang/index.ts';
import { nl } from '../src/lang/nl.ts';

test('every language list keeps its placeholders', () => {
  for (const l of LANGUAGES) assert.deepEqual(check(l), []);
  assert.equal(new Set(LANGUAGES.map((l) => l.code)).size, LANGUAGES.length);
  assert.equal(LANGUAGES[0].code, 'en');
});

test('exact text, white space and unknown text', () => {
  const t = new Translator(nl);
  assert.equal(t.text('Save'), 'Opslaan');
  assert.equal(t.text('  Save\n  '), ' Opslaan ');
  assert.equal(t.text('Hide   panel'), 'Paneel verbergen');
  assert.equal(t.text('Something the list does not have'), undefined);
  assert.equal(t.text('24188'), undefined);
});

test('placeholders: numbers, names and nested parts', () => {
  const t = new Translator(nl);
  assert.equal(t.text('running 42 mm/s'), 'rijdt 42 mm/s');
  assert.equal(t.text('Forest placed. Drag to move it, Delete to remove it.'), 'Bos geplaatst. Sleep om te verplaatsen, Delete om te verwijderen.');
  // a lower-case name inside a sentence uses the capitalised entry
  assert.equal(t.text('Painting grass: drag over the ground. Esc stops.'), 'gras schilderen: sleep over de grond. Esc stopt.');
  // decimals get a comma
  assert.equal(t.text('Curve R1 7.5°'), 'Gebogen R1 7,5°');
  assert.equal(t.text('5.78 m · 34 track pieces'), '5,78 m · 34 railstukken');
  // a generator name built from parts
  assert.equal(t.text('Along the table edge with station and 2 sidings'), 'Langs de tafelrand met station en 2 opstelsporen');
  // several sentences, each on the list
  assert.equal(t.text('Loop that follows the shape of the table. Sidings to park trains.'), 'Lus die de vorm van de tafel volgt. Opstelsporen om treinen te parkeren.');
});

test('parts-only keys never translate a whole text', () => {
  const t = new Translator(nl);
  assert.equal(t.text('station and yard'), undefined);
  assert.equal(t.text('Loop with inlet with station and yard'), 'Lus met inham met station en rangeerterrein');
});
