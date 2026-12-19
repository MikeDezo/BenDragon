import assert from 'node:assert/strict';
import fs from 'node:fs';
import { resolveUniversalRoll } from '../src/universal-chart-data.js';

const source = fs.readFileSync(new URL('../src/character-sheet.js', import.meta.url), 'utf8');

function loadFunction(name, nextFunction, dependencies = {}) {
  const start = source.indexOf(`function ${name}(`);
  const end = source.indexOf(`\nfunction ${nextFunction}(`, start);
  assert.notEqual(start, -1, `Expected to find ${name} in character-sheet.js`);
  assert.notEqual(end, -1, `Expected to find ${nextFunction} after ${name}`);
  const names = Object.keys(dependencies);
  const values = Object.values(dependencies);
  return new Function(...names, `${source.slice(start, end)}; return ${name};`)(...values);
}

const getCharacterStatSum = loadFunction('getCharacterStatSum', 'isBlockSkillName');
const isBlockSkillName = loadFunction('isBlockSkillName', 'isCounterStrikeSkillName');
const isCounterStrikeSkillName = loadFunction('isCounterStrikeSkillName', 'isDefensiveActionName');
const isDefensiveActionName = loadFunction('isDefensiveActionName', 'parseActionCostType');
const parseActionCostType = loadFunction('parseActionCostType', 'getRemainingActionInfo', {
  isBlockSkillName,
  isCounterStrikeSkillName,
  isDefensiveActionName
});
const getRemainingActionInfo = loadFunction('getRemainingActionInfo', 'consumeCharacterAction');
const computeActionTotalInfo = loadFunction('computeActionTotalInfo', 'resolveActionTotalRounding');
const resolveActionTotalRounding = loadFunction('resolveActionTotalRounding', 'getResolvedActionTotalRoll');
const getResolvedActionTotalRoll = loadFunction('getResolvedActionTotalRoll', 'displayAndAnnounceRollResult');

// #.0 through #.4 should NOT blink or be rollable
for (const [statSum, expectedFormatted] of [
  [180, '2.0'],
  [189, '2.1'],
  [198, '2.2'],
  [207, '2.3'],
  [216, '2.4'],
  [270, '3.0']
]) {
  const info = computeActionTotalInfo(statSum);
  assert.equal(info.formatted, expectedFormatted);
  assert.equal(info.canRollRounding, false, `Expected ${expectedFormatted} not to blink`);
}

// #.5 through #.9 SHOULD blink and be rollable
for (const [statSum, expectedFormatted, expectedDown, expectedUp] of [
  [45, '0.5', 0, 1],
  [225, '2.5', 2, 3],
  [234, '2.6', 2, 3],
  [243, '2.7', 2, 3],
  [252, '2.8', 2, 3],
  [261, '2.9', 2, 3]
]) {
  const info = computeActionTotalInfo(statSum);
  assert.equal(info.formatted, expectedFormatted);
  assert.equal(info.canRollRounding, true, `Expected ${expectedFormatted} to blink`);
  assert.equal(info.roundDown, expectedDown);
  assert.equal(info.roundUp, expectedUp);
}

// White, crit-fail, and green -> Round Down; yellow, red, crit-success -> Round Up
const info26 = computeActionTotalInfo(234);
for (const outcome of ['crit-fail', 'fail', 'green']) {
  const result = resolveActionTotalRounding(info26, outcome);
  assert.equal(result.isRoundUp, false, `Expected ${outcome} to round down`);
  assert.equal(result.direction, 'Round Down');
  assert.equal(result.resolvedActions, 2);
}
for (const outcome of ['yellow', 'red', 'crit-success']) {
  const result = resolveActionTotalRounding(info26, outcome);
  assert.equal(result.isRoundUp, true, `Expected ${outcome} to round up`);
  assert.equal(result.direction, 'Round Up');
  assert.equal(result.resolvedActions, 3);
}

// With Karma targetTier='yellow', white and green rolls are boosted into yellow -> Round Up
for (const outcome of ['crit-fail', 'fail', 'green', 'yellow', 'red', 'crit-success']) {
  const result = resolveActionTotalRounding(info26, outcome, 'yellow');
  assert.equal(result.isRoundUp, true, `Expected ${outcome} with Yellow Karma target to round up`);
  assert.equal(result.direction, 'Round Up');
  assert.equal(result.resolvedActions, 3);
  assert.equal(result.usedKarmaTarget, true);
}

// Integration with resolveUniversalRoll for Fighting stat = 20
const whiteRoll = resolveUniversalRoll(20, 10);
assert.equal(resolveActionTotalRounding(info26, whiteRoll.outcomeType).resolvedActions, 2);
const greenRoll = resolveUniversalRoll(20, 60);
assert.equal(greenRoll.outcomeType, 'green');
assert.equal(resolveActionTotalRounding(info26, greenRoll.outcomeType).resolvedActions, 2);
const yellowRoll = resolveUniversalRoll(20, 88);
assert.equal(yellowRoll.outcomeType, 'yellow');
assert.equal(resolveActionTotalRounding(info26, yellowRoll.outcomeType).resolvedActions, 3);
const redRoll = resolveUniversalRoll(20, 97);
assert.equal(redRoll.outcomeType, 'red');
assert.equal(resolveActionTotalRounding(info26, redRoll.outcomeType).resolvedActions, 3);
const critRoll = resolveUniversalRoll(20, 100);
assert.equal(critRoll.outcomeType, 'crit-success');
assert.equal(resolveActionTotalRounding(info26, critRoll.outcomeType).resolvedActions, 3);

// Saved resolved roll invalidates when stats change rawTenths or leave #.5-#.9
const char = {
  data: {
    actionTotalRoll: { rawTenths: 26, resolvedActions: 3, direction: 'Round Up', outcomeType: 'yellow' }
  }
};
assert.equal(getResolvedActionTotalRoll(char, computeActionTotalInfo(234))?.resolvedActions, 3);
assert.equal(getResolvedActionTotalRoll(char, computeActionTotalInfo(243)), null);
assert.equal(getResolvedActionTotalRoll(char, computeActionTotalInfo(216)), null);

// Initiative roll resets saved actionTotalRoll and sets FullRestante & FreeRestante to base Action Total
let saveCalls = 0;
const mockState = {
  characters: {
    hero1: {
      name: 'Hero',
      updatedAt: 0,
      data: {
        stats: {
          Fighting: '26',
          Strength: '26',
          Agility: '26',
          Endurance: '26',
          Speed: '26',
          Intelligence: '26',
          Wisdom: '26',
          Intuition: '26',
          Psyche: '26',
          FullRestante: '0',
          FreeRestante: '1'
        },
        actionTotalRoll: { rawTenths: 26, resolvedActions: 3, direction: 'Round Up', outcomeType: 'yellow' }
      }
    }
  },
  updatedAt: 0
};
const resetInitiativeRollIds = new Set();
let mockWeaponFlags = { freeBlock: true, combo: true };
const mockGetSelectedWeaponDamageInfo = () => ({ ...mockWeaponFlags });
const resetActionTotalRollForCharacter = loadFunction('resetActionTotalRollForCharacter', 'recordInitiative', {
  state: mockState,
  queueSave: () => { saveCalls += 1; },
  resetInitiativeRollIds,
  computeActionTotalInfo,
  getCharacterStatSum,
  getSelectedWeaponDamageInfo: mockGetSelectedWeaponDamageInfo
});
const consumeCharacterAction = loadFunction('consumeCharacterAction', 'refundCharacterAction', {
  state: mockState,
  queueSave: () => { saveCalls += 1; }
});
const refundCharacterAction = loadFunction('refundCharacterAction', 'expireTempCounterStrikeFreeAction', {
  state: mockState,
  queueSave: () => { saveCalls += 1; }
});
const expireTempCounterStrikeFreeAction = loadFunction('expireTempCounterStrikeFreeAction', 'applyCritical100ActionEffects', {
  state: mockState,
  queueSave: () => { saveCalls += 1; }
});
const applyCritical100ActionEffects = loadFunction('applyCritical100ActionEffects', 'grantWeaponComboIfEligible', {
  state: mockState,
  queueSave: () => { saveCalls += 1; },
  refundCharacterAction
});
const grantWeaponComboIfEligible = loadFunction('grantWeaponComboIfEligible', 'resetActionTotalRollForCharacter', {
  state: mockState,
  queueSave: () => { saveCalls += 1; },
  getSelectedWeaponDamageInfo: mockGetSelectedWeaponDamageInfo
});

assert.equal(resetActionTotalRollForCharacter('hero1', 'Hero', 'ini_1'), true);
assert.equal(mockState.characters.hero1.data.actionTotalRoll, undefined);
assert.equal(mockState.characters.hero1.data.stats.FullRestante, '2');
assert.equal(mockState.characters.hero1.data.stats.FreeRestante, '2');
assert.equal(mockState.characters.hero1.data.stats.FreeBlock, '1');
assert.equal(mockState.characters.hero1.data.stats.Combo, '0');
assert.equal(mockState.characters.hero1.data.comboGrantedThisRound, false);
assert.equal(saveCalls, 1);
assert.equal(getResolvedActionTotalRoll(mockState.characters.hero1, computeActionTotalInfo(234)), null);
// Same initiative rollId is deduplicated
assert.equal(resetActionTotalRollForCharacter('hero1', 'Hero', 'ini_1'), false);

// Action cost parsing
assert.equal(parseActionCostType('', { kind: 'weapon-attack', isOpportunityAttack: false }), 'full');
assert.equal(parseActionCostType('', { kind: 'weapon-attack', isOpportunityAttack: true }), 'free');
assert.equal(parseActionCostType('', { kind: 'weapon-attack', isCombo: true }), 'combo');
assert.equal(parseActionCostType('Normal', { kind: 'skill', name: 'Strike' }), 'full');
assert.equal(parseActionCostType('Free', { kind: 'skill', name: 'Counter Attack' }), 'free');
assert.equal(parseActionCostType('', { kind: 'skill', name: 'Block', skillType: 'Defense' }), 'full');
assert.equal(parseActionCostType('Normal', { kind: 'skill', name: 'Block', skillType: 'Defense', isFreeBlock: true }), 'free-block');
assert.equal(parseActionCostType('', { kind: 'skill', name: 'Blocage', skillType: 'Defense', isFreeBlock: true }), 'free-block');
assert.equal(parseActionCostType('Normal', { kind: 'skill', name: 'Dodge', skillType: 'Defense', isFreeBlock: true }), 'full');
assert.equal(parseActionCostType('', { kind: 'skill', name: 'Dodge' }), 'full');
assert.equal(parseActionCostType('', { kind: 'skill', name: 'Parry' }), 'full');
assert.equal(parseActionCostType('', { kind: 'skill', name: 'Parade' }), 'full');
assert.equal(parseActionCostType('', { kind: 'skill', name: 'Perception', skillType: 'Hors-Combat' }), null);
assert.equal(parseActionCostType('Normal', { kind: 'spell', name: 'Counter Spell' }), 'full');
assert.equal(parseActionCostType('Free', { kind: 'spell', name: 'Quick Ward' }), 'free');
assert.equal(parseActionCostType('', { kind: 'spell', name: 'Ritual' }), null);

// Free Block consumption uses FreeBlock instead of FullRestante
consumeCharacterAction(mockState.characters.hero1, 'free-block');
assert.equal(mockState.characters.hero1.data.stats.FreeBlock, '0');
assert.equal(mockState.characters.hero1.data.stats.FullRestante, '2');

// First attack with a Combo weapon grants 1 Combo once per round
assert.equal(grantWeaponComboIfEligible(mockState.characters.hero1), true);
assert.equal(mockState.characters.hero1.data.stats.Combo, '1');
assert.equal(grantWeaponComboIfEligible(mockState.characters.hero1), false);
assert.equal(mockState.characters.hero1.data.stats.Combo, '1');

// Combo attack consumes Combo instead of FullRestante
consumeCharacterAction(mockState.characters.hero1, 'combo');
assert.equal(mockState.characters.hero1.data.stats.Combo, '0');
assert.equal(mockState.characters.hero1.data.stats.FullRestante, '2');

// Action consumption decrements FullRestante / FreeRestante and floors at 0
consumeCharacterAction(mockState.characters.hero1, 'full');
assert.equal(mockState.characters.hero1.data.stats.FullRestante, '1');
assert.equal(mockState.characters.hero1.data.stats.FreeRestante, '2');
consumeCharacterAction(mockState.characters.hero1, 'free');
assert.equal(mockState.characters.hero1.data.stats.FullRestante, '1');
assert.equal(mockState.characters.hero1.data.stats.FreeRestante, '1');
consumeCharacterAction(mockState.characters.hero1, 'full');
consumeCharacterAction(mockState.characters.hero1, 'full');
assert.equal(mockState.characters.hero1.data.stats.FullRestante, '0');

// New round initiative roll resets actions back to base Action Total, restores FreeBlock=1, resets Combo=0
assert.equal(resetActionTotalRollForCharacter('hero1', 'Hero', 'ini_2'), true);
assert.equal(mockState.characters.hero1.data.stats.FullRestante, '2');
assert.equal(mockState.characters.hero1.data.stats.FreeRestante, '2');
assert.equal(mockState.characters.hero1.data.stats.FreeBlock, '1');
assert.equal(mockState.characters.hero1.data.stats.Combo, '0');
assert.equal(mockState.characters.hero1.data.comboGrantedThisRound, false);

// Weapon without Free Block or Combo resets FreeBlock=0 and does not grant Combo
mockWeaponFlags = { freeBlock: false, combo: false };
assert.equal(resetActionTotalRollForCharacter('hero1', 'Hero', 'ini_3'), true);
assert.equal(mockState.characters.hero1.data.stats.FreeBlock, '0');
assert.equal(grantWeaponComboIfEligible(mockState.characters.hero1), false);
assert.equal(mockState.characters.hero1.data.stats.Combo, '0');

// Remaining action availability checks block rolls when requested action pool is 0
assert.equal(getRemainingActionInfo(mockState.characters.hero1, 'full').available, true);
assert.equal(getRemainingActionInfo(mockState.characters.hero1, 'free').available, true);
assert.equal(getRemainingActionInfo(mockState.characters.hero1, 'free-block').available, false);
assert.equal(getRemainingActionInfo(mockState.characters.hero1, 'combo').available, false);
assert.equal(getRemainingActionInfo(mockState.characters.hero1, null).available, true);
assert.equal(getRemainingActionInfo(mockState.characters.hero1, null).required, false);
mockState.characters.hero1.data.stats.FullRestante = '0';
mockState.characters.hero1.data.stats.FreeRestante = '0';
assert.equal(getRemainingActionInfo(mockState.characters.hero1, 'full').available, false);
assert.equal(getRemainingActionInfo(mockState.characters.hero1, 'free').available, false);

// Critical 100 on Defense (Block/Dodge/Parry): refunds defensive action + grants temporary Free Action for Counter Strike
const hero = mockState.characters.hero1;
hero.data.stats.FullRestante = '1';
hero.data.stats.FreeRestante = '0';
hero.data.tempCounterStrikeFreeAction = false;
const defCrit = applyCritical100ActionEffects(hero, { kind: 'skill', actionCostType: 'full', isDefense: true, isCounterStrike: false });
assert.equal(defCrit.type, 'defense-crit-100');
assert.equal(hero.data.stats.FullRestante, '2');
assert.equal(hero.data.stats.FreeRestante, '1');
assert.equal(hero.data.tempCounterStrikeFreeAction, true);

// Counter Strike uses that temporary Free Action
assert.equal(parseActionCostType('Normal', { kind: 'skill', name: 'Counter Strike', hasTempCounterStrikeFree: true }), 'free');
hero.data.tempCounterStrikeFreeAction = false;
consumeCharacterAction(hero, 'free');
assert.equal(hero.data.stats.FreeRestante, '0');

// Critical 100 on Counter Strike grants +1 Full Action
const csCrit = applyCritical100ActionEffects(hero, { kind: 'skill', actionCostType: 'free', isDefense: false, isCounterStrike: true });
assert.equal(csCrit.type, 'attack-crit-100');
assert.equal(hero.data.stats.FullRestante, '3');

// If another roll happens before Counter Strike, temporary Free Action is lost
hero.data.stats.FreeRestante = '0';
applyCritical100ActionEffects(hero, { kind: 'skill', actionCostType: 'free-block', isDefense: true, isCounterStrike: false });
assert.equal(hero.data.stats.FreeBlock, '1');
assert.equal(hero.data.stats.FreeRestante, '1');
assert.equal(hero.data.tempCounterStrikeFreeAction, true);
assert.equal(expireTempCounterStrikeFreeAction(hero), true);
assert.equal(hero.data.stats.FreeRestante, '0');
assert.equal(hero.data.tempCounterStrikeFreeAction, false);
assert.equal(expireTempCounterStrikeFreeAction(hero), false);

// Critical 100 on Weapon Attack grants +1 Full Action
hero.data.stats.FullRestante = '1';
const atkCrit = applyCritical100ActionEffects(hero, { kind: 'weapon-attack', actionCostType: 'full', isDefense: false, isCounterStrike: false });
assert.equal(atkCrit.type, 'attack-crit-100');
assert.equal(hero.data.stats.FullRestante, '2');

// Critical 100 on Spell refunds the action used (Full or Free)
hero.data.stats.FullRestante = '1';
hero.data.stats.FreeRestante = '1';
const spellFullCrit = applyCritical100ActionEffects(hero, { kind: 'spell', actionCostType: 'full', isDefense: false, isCounterStrike: false });
assert.equal(spellFullCrit.type, 'spell-crit-100');
assert.equal(hero.data.stats.FullRestante, '2');
const spellFreeCrit = applyCritical100ActionEffects(hero, { kind: 'spell', actionCostType: 'free', isDefense: false, isCounterStrike: false });
assert.equal(spellFreeCrit.type, 'spell-crit-100');
assert.equal(hero.data.stats.FreeRestante, '2');

console.log('✅ Action Total rounding & remaining actions tests passed.');
