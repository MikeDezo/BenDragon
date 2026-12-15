import assert from 'node:assert/strict';
import fs from 'node:fs';

const source = fs.readFileSync(new URL('../src/character-sheet.js', import.meta.url), 'utf8');

function loadFunction(name, nextFunction, dependencies = {}) {
  const start = source.indexOf(`function ${name}(`);
  const end = source.indexOf(`\nfunction ${nextFunction}(`, start);
  assert.notEqual(start, -1, `Expected to find ${name} in character-sheet.js`);
  assert.notEqual(end, -1, `Expected to find the end of ${name} in character-sheet.js`);
  return new Function(...Object.keys(dependencies), `${source.slice(start, end)}; return ${name};`)(...Object.values(dependencies));
}

const normalizeDmNoteRows = loadFunction('normalizeDmNoteRows', 'syncDmNoteRows');
const syncDmNoteRows = loadFunction('syncDmNoteRows', 'setSharedDmNotes', { normalizeDmNoteRows });
const getAvailableTabs = loadFunction('getAvailableTabs', 'updateUserRole', {
  tabs: [
    'Infos', 'Stats', 'Action Types', 'Skills', 'Spell', 'Specialisations',
    'Weapons', 'Armor', 'Inventory', 'Currency', 'Relations', 'Monture', 'Note du joueur',
    'Unique Power', 'Custom Roll', 'DM note'
  ],
  user: { role: 'PLAYER' }
});
const characters = {
  first: { updatedAt: 1, data: { tables: { 'Note du joueur': [['private note']] } } },
  second: { updatedAt: 2, data: { tables: {} } }
};
const sharedRows = [['shared DM note'], ['another shared note']];

syncDmNoteRows(characters, sharedRows, 10);

assert.deepEqual(characters.first.data.tables['DM note'], sharedRows);
assert.deepEqual(characters.second.data.tables['DM note'], sharedRows);
assert.notEqual(characters.first.data.tables['DM note'], characters.second.data.tables['DM note']);
assert.equal(characters.first.updatedAt, 10);
assert.equal(characters.second.updatedAt, 10);
assert.deepEqual(characters.first.data.tables['Note du joueur'], [['private note']]);
assert.deepEqual(normalizeDmNoteRows({ 1: ['second'], 0: ['first'] }), [['first'], ['second']]);
assert.deepEqual(normalizeDmNoteRows([]), []);
assert.equal(getAvailableTabs().includes('DM note'), true);

console.log('DM note sync tests passed.');
