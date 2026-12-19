import './character-sheet.css';
import OBR from '@owlbear-rodeo/sdk';
import { chartRankCodes, chartRankNames, chartRankValues, chartStatRanges, chartRows, resolveUniversalRoll } from './universal-chart-data.js';
import { convertGoogleSheetUrlToXlsx, readWorkbookFromData, parseWorkbookToCharacterData, mergeCharacterData } from './sheet-importer.js';
import sadhornUrl from '../sounds/sadhorn.mp3';
import wowUrl from '../sounds/wow.mp3';
import wrongAnswerUrl from '../sounds/wrong-answer-sound-effect.mp3';

const tabs = [
  'Infos', 'Stats', 'Action Types', 'Skills', 'Spell', 'Specialisations',
  'Weapons', 'Armor', 'Inventory', 'Currency', 'Relations', 'Monture', 'Note du joueur',
  'Unique Power', 'Custom Roll', 'DM note'
];

// Proactively purge any legacy character sheet data from browser storage / cache
function purgeBrowserCharacterCache() {
  try {
    localStorage.removeItem('terranova.characterSheets');
    localStorage.removeItem('characterSheets');
    sessionStorage.removeItem('terranova.characterSheets');
    sessionStorage.removeItem('characterSheets');
    if (typeof window !== 'undefined' && 'caches' in window) {
      caches.keys().then((names) => {
        for (const name of names) {
          if (name.includes('character') || name.includes('terranova')) {
            caches.delete(name);
          }
        }
      }).catch(() => {});
    }
  } catch (e) {}
}

purgeBrowserCharacterCache();

const infoFields = [['Player Name', 'playerName'], ['Name', 'name'], ['Gender', 'gender'], ['Origins', 'origins'], ['Age', 'age'], ['Heigth', 'height'], ['Weigth', 'weight'], ['Eyes Color', 'eyesColor'], ['Hairs Color', 'hairColor'], ['Skin Color', 'skinColor'], ['Languages', 'languages'], ['Alphabet', 'alphabet'], ['Gods', 'gods'], ['Xp to spend/Total', 'xp'], ['BackGround', 'background']];
const DEFAULT_TABLE_ROWS = 2;
const stats = ['Fighting', 'Strength', 'Agility', 'Endurance', 'Speed', 'Intelligence', 'Wisdom', 'Intuition', 'Psyche', 'Luck', 'Karma'];
let pendingDependentSkillRoll = null;
let pendingActionTotalRoll = null;
let quickAccessVsIntensity = '';
let quickAccessD100Mode = '';
let quickAccessOpportunityAttack = false;
let quickAccessFreeBlock = false;
let quickAccessCombo = false;
let quickAccessDependentFocusCost = null;
let copiedTableRowText = null;
let copiedTableRowTable = null;
const tables = {
  'Action Types': ['Name', 'Action Type', 'Description', 'Critical 1', 'White', 'Green', 'Yellow', 'Red', 'Natural Red', 'Critical 100'],
  Skills: ['Name', 'Skill Type', 'Stat', 'CS Level', 'Action Type', 'Focus Cost', 'Description', 'White', 'Green', 'Yellow', 'Red', 'Natural Red', 'Critical Red', 'Specialisation'],
  Spell: ['Name', 'Scell Value', 'Action Type', 'Mana Cost', 'Scells', 'Description', 'Intention', 'White', 'Green', 'Yellow', 'Red', 'Natural Red', 'Critical Red', 'Roll Stat', 'Specialisation'],
  Specialisations: ['Name', 'Actual LVL', 'Touch Bonus', 'Potential Bonus', 'Special Effect', 'Ini Bonus'],
  Weapons: ['Name', 'Description', 'Specialisation', 'Touch Stat', 'Touch Bonus', 'Touch CS', 'Damage Bonus Stat', 'Effective Range', 'Yellow Range', 'Red Range', 'Dice', 'Potential Bonus', 'Two handed?', 'Free Block', 'Combo', 'Quality', 'Critical Multiplier'],
  Armor: ['Name', 'Physical Protection', 'Energy Protection', 'Quality', 'Rune Slots', 'Runes', 'Description'],
  Inventory: ['Qte', 'Name', 'Description', 'Localisation'],
  Relations: ['Name', 'Race', 'Genre', 'Age', 'Link', 'Relation Type', 'Description'],
  Monture: ['Name', 'Type', 'Speed', 'Armor', 'Notes'],
  'Note du joueur': ['Note'],
  'DM note': ['Note'],
  'Unique Power': ['Name', 'Description', 'Cost']
};
const WEAPON_STORAGE_COLUMNS = [0, 12, 9, 1, 11, 15, 2, 3, 4, 5, 6, 14, 10, 16, 17, 8, 13];

const ACTION_TYPES_ROWS = [
  ['Attaque Normal', 'Full', 'Une attaque normale représente une attaque effectuée sans compétence particulière, sans spécialisation ou sans technique spéciale.', "Déclenche une attaque d'opportunité de la part de l'adversaire à l'aide d'une Action de Réaction.", 'Échec', 'Réussite', 'Réussite', 'Réussite', 'Coup Critique\n+50% de dégats', 'Coup Critique\n+5 Karma\n+50% de dégats\n+1 Action instantannément'],
  ['Désengagement', 'Full', 'Se désengager d\'un combat en cour.\nRisque d\'attaque d\'opportunité.', '', '-', '-', '-', '-', '-', '-'],
  ["Attaque d'oportunité", 'Free', "Une attaque d'opportunité consomme une Action libre.", "Déclenche une attaque d'opportunité de la part de l'adversaire à l'aide d'une Action de Réaction.", 'Échec', 'Réussite', 'Réussite', 'Réussite', 'Coup Critique\n+50% de dégats', 'Coup Critique\n+5 Karma\n+50% de dégats\n+1 Action instantannément'],
  ['Action libre', 'Free', 'Un personnage peut utiliser un nombre maximal d\'Actions libres par round égal à son nombre d\'Actions normales.\nLes Actions libres ne sont jamais automatiques.\nElles doivent toujours être accordées par une règle, une compétence, une capacité ou une circonstance particulière.\nUne attaque normale ne donne jamais d\'Action libre.\nCertaines règles, comme un Rouge naturel ou un 100 naturel, peuvent accorder des Actions libres supplémentaires qui ne comptent pas dans cette limite.', '', '', '', '', '', '', ''],
  ['Blocage', 'Full, Fighting', "Le Blocage permet d'encaisser une attaque grâce à un bouclier ou à une arme", '', 'Échec', 'Augmente +10 la valeur de blocage', 'Augmente +20 la valeur de blocage', 'Augmente +30 la valeur de blocage\nAccorde une contre-attaque en Action libre', 'Augmente +50 la valeur de blocage\nAccorde une contre-attaque en Action libre', 'Évite complètement les dégâts\nAccorde une contre-attaque sans utiliser d\'Action libre\nL\'Action défensive n\'est pas consommée.\n+5 Karma'],
  ['Parade', 'Full, Fighting', 'La Parade permet de dévier une attaque de mêlée ou une attaque à distance', '', 'Échec', 'Réduit 25 % des dégâts\n+ 1 Focus', 'Réduit 50 % des dégâts\n+ 1 Focus', 'Réduit 75 % des dégâts\n+ 1 Focus\nAccorde une contre-attaque en Action libre', 'Réduit 75 % des dégâts\n+ 3 Focus\nAccorde une contre-attaque en Action libre', 'Évite complètement les dégâts\n+ 3 Focus\nAccorde une contre-attaque sans utiliser d\'Action libre\nL\'Action défensive n\'est pas consommée.\n+5 Karma'],
  ['Esquive', 'Full, Agilité', "L'Esquive permet d'éviter une attaque de mêlée ou une attaque à distance\nDoit matcher au minimum la couleur de l'Attaquant pour réussir l'esquive", '', 'Échec', 'Évite 50 % des dégâts', 'Évite complètement les dégâts', 'Évite complètement les dégâts\nAccorde une contre-attaque en Action libre', 'Évite complètement les dégâts\nAccorde une contre-attaque en Action libre', 'Évite complètement les dégâts\nAccorde une contre-attaque sans utiliser d\'Action libre\n+3 CS\n+5 Karma'],
  ['Counter Attack', 'Free Action', "Votre action défensive exécuter dans une telle efficacité que vous surprenez l'ennemi d'une contre-attaque", '', 'Échec', "50% de l'attaque standard", "75% de l'attaque standard", 'Attaque standard', 'Attaque standard x 1.5', 'Attaque standard x 2']
];

const DEFAULT_SKILLS_ROWS = [
  ['Acrobaties', 'Hors-Combat', 'Agility', '', '', '', "Garder l'équilibre, faire une roulade, franchir un obstacle difficile, marcher sur une surface étroite", '', '', '', '', '', ''],
  ['Arcanes', 'Hors-Combat', 'Intelligence', '', '', '', "Comprendre la magie, identifier un phénomène magique, reconnaître un sort ou une théorie magique", '', '', '', '', '', ''],
  ['Athlétisme', 'Hors-Combat', 'Depend', '', '', '', "Grimper, sauter, nager, pousser, tirer, accomplir un effort physique", '', '', '', '', '', ''],
  ['Concentration', 'Hors-Combat', 'Depend', '', '', '', '', '', '', '', '', '', ''],
  ['Crochetage', 'Hors-Combat', 'Agility', '', '', '', "Ouvrir une serrure, désamorcer un mécanisme simple, manipuler un verrou", '', '', '', '', '', ''],
  ['Discrétion', 'Hors-Combat', 'Agility', '', '', '', "Se cacher, avancer silencieusement, éviter d'être repéré", '', '', '', '', '', ''],
  ['Étiquette', 'Hors-Combat', 'Wisdom', '', '', '', "Connaître les règles de politesse, les usages sociaux, les bonnes manières et le comportement attendu selon le milieu, le rang ou la culture.", '', '', '', '', '', ''],
  ['Intimidation', 'Hors-Combat', 'Depend', '', '', '', "Menacer, imposer sa présence ou forcer quelqu'un à céder", '', '', '', '', '', ''],
  ['Investigation', 'Hors-Combat', 'Intelligence', '', '', '', "Fouiller une pièce, rechercher un indice, comprendre une scène, déduire ce qui s'est passé", '', '', '', '', '', ''],
  ['Lecture des Runes Auroriennes', 'Hors-Combat', 'Intelligence', '', '', '', "Lire, reconnaître et interpréter les runes auroriennes utilisées dans les enchantements, artefacts, mécanismes magitek, sceaux et inscriptions anciennes ou techniques.", '', '', '', '', '', ''],
  ['Orientation', 'Hors-Combat', 'Wisdom', '', '', '', "Lire une carte, utiliser des repères, retrouver son chemin, déterminer une direction", '', '', '', '', '', ''],
  ['Perception', 'Hors-Combat', 'Intuition', '', '', '', "Remarquer un bruit, une silhouette, une odeur, un mouvement ou un détail inhabituel", '', '', '', '', '', ''],
  ['Performance', 'Hors-Combat', 'Psyche', '', '', '', "Jouer de la musique, chanter, danser, raconter une histoire ou captiver un public", '', '', '', '', '', ''],
  ['Perspicacité', 'Hors-Combat', 'Intuition', '', '', '', "Comprendre l'attitude, les intentions ou l'état émotionnel d'une personne", '', '', '', '', '', ''],
  ['Persuasion', 'Hors-Combat', 'Depend', '', '', '', "Convaincre quelqu'un par des arguments sincères ou une négociation", '', '', '', '', '', ''],
  ['Pistage', 'Hors-Combat', 'Intuition', '', '', '', "Suivre des traces, reconnaître le passage d'une créature, déterminer une direction ou l'âge approximatif d'une piste", '', '', '', '', '', ''],
  ['Premier Soins', 'Hors-Combat', 'Depend', '', '', '', "Examiner une blessure, identifier une maladie, stabiliser quelqu'un, déterminer une cause de mort", '', '', '', '', '', ''],
  ['Saving Throw', 'Hors-Combat', 'Depend', '', '', '', '', '', '', '', '', '', ''],
  ['Survie', 'Hors-Combat', 'Endurance', '', '', '', "Trouver de la nourriture, installer un camp, éviter les dangers naturels, survivre dans un environnement hostile", '', '', '', '', '', ''],
  ['Tromperie', 'Hors-Combat', 'Depend', '', '', '', "Mentir, cacher ses intentions, inventer une histoire crédible, maintenir une fausse identité", '', '', '', '', '', ''],
  ['Protocole', 'Hors-Combat', 'Depend', '', '', '', "Connaître et appliquer les procédures officielles, militaires, diplomatiques, administratives ou cérémonielles propres à une institution ou à une autorité.", '', '', '', '', '', '']
];

function isSkillsEmpty(skillsRows) {
  if (!skillsRows) return true;
  let arr = skillsRows;
  if (!Array.isArray(arr)) {
    if (typeof arr === 'object') {
      arr = Object.values(arr);
    } else {
      return true;
    }
  }
  if (arr.length === 0) return true;
  return arr.every((r) => {
    if (!r) return true;
    if (Array.isArray(r)) {
      return r.every((v) => v === undefined || v === null || String(v).trim() === '');
    }
    if (typeof r === 'object') {
      return Object.values(r).every((v) => v === undefined || v === null || String(v).trim() === '');
    }
    return true;
  });
}

const app = document.querySelector('#root');
let activeTab = 'Infos';
let state = { characters: {}, assignments: {}, rollHistory: [], initiativeTracker: {}, knownPlayers: {} };
let user = { id: 'local-player', name: 'Local Player', role: 'GM' };
let players = [];
let activeCharacterId = null;
let sharedDmNoteRows = [{}];

function normalizeDmNoteRows(rows) {
  if (Array.isArray(rows)) return rows;
  if (rows && typeof rows === 'object') {
    return Object.keys(rows).sort((a, b) => Number(a) - Number(b)).map((key) => rows[key]);
  }
  return [{}];
}

function syncDmNoteRows(characters, rows, updatedAt = Date.now()) {
  const normalizedRows = normalizeDmNoteRows(rows);
  const serializedRows = JSON.stringify(normalizedRows);
  Object.values(characters || {}).forEach((character) => {
    if (!character) return;
    character.data ??= {};
    character.data.tables ??= {};
    if (JSON.stringify(character.data.tables['DM note']) === serializedRows) return;
    character.data.tables['DM note'] = JSON.parse(serializedRows);
    if (Number.isFinite(updatedAt)) character.updatedAt = updatedAt;
  });
  return normalizedRows;
}

function setSharedDmNotes(rows, updatedAt = Date.now()) {
  sharedDmNoteRows = normalizeDmNoteRows(rows);
  sharedDmNoteRows = syncDmNoteRows(state.characters, sharedDmNoteRows, updatedAt);
}

function initializeSharedDmNotesFromCharacters() {
  const source = Object.values(state.characters || {})
    .filter((character) => character?.data?.tables?.['DM note'] !== undefined)
    .sort((a, b) => (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0))[0];
  sharedDmNoteRows = normalizeDmNoteRows(source?.data?.tables?.['DM note']);
  syncDmNoteRows(state.characters, sharedDmNoteRows, null);
}

function getAvailableTabs() {
  if (user.role === 'GM') {
    return ['Rolls & Ini', ...tabs];
  }
  return tabs;
}

function updateUserRole(newRole, newName) {
  let changed = false;
  if (newRole && user.role !== newRole) {
    user.role = newRole;
    changed = true;
  }
  if (newName && user.name !== newName) {
    user.name = newName;
    changed = true;
  }

  if (user.role !== 'GM') {
    const myChars = getAssignedCharacters(user.id);
    if (!myChars.some(([id]) => id === activeCharacterId)) {
      activeCharacterId = myChars[0]?.[0] || null;
    }
    if (activeTab === 'Rolls & Ini' || !getAvailableTabs().includes(activeTab)) {
      activeTab = 'Infos';
    }
  } else {
    if (!activeCharacterId || !state.characters[activeCharacterId]) {
      const sorted = getSortedDmCharacterEntries();
      activeCharacterId = sorted[0]?.[0] || Object.keys(state.characters)[0] || null;
    }
  }

  try {
    localStorage.setItem('terranova.currentUser', JSON.stringify(user));
    if (activeCharacterId) {
      localStorage.setItem('terranova.activeCharId', activeCharacterId);
    } else {
      localStorage.removeItem('terranova.activeCharId');
    }
    localStorage.setItem('terranova.activeTab', activeTab);
  } catch (e) {}

  return changed;
}

const esc = (value = '') => String(value).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
const blankCharacter = (name = 'New Character') => ({
  name,
  ownerId: null,
  ownerName: '',
  updatedAt: Date.now(),
  data: {
    info: {},
    stats: {
      Fighting: '6',
      Strength: '6',
      Agility: '6',
      Endurance: '6',
      Speed: '6',
      Intelligence: '6',
      Wisdom: '6',
      Intuition: '6',
      Psyche: '6',
      Luck: '0',
      Karma: '0',
      CombatCapacityBonus: '0',
      ManaPoolBonus: '0',
      Focus: '0',
      FullRestante: '0',
      FreeRestante: '0',
      FreeBlock: '0',
      Combo: '0'
    },
    tables: {
      Weapons: Array.from({ length: DEFAULT_TABLE_ROWS }, () => ({})),
      Armor: Array.from({ length: DEFAULT_TABLE_ROWS }, () => ({})),
      Inventory: Array.from({ length: DEFAULT_TABLE_ROWS }, () => ({})),
      Relations: Array.from({ length: DEFAULT_TABLE_ROWS }, () => ({})),
      Skills: DEFAULT_SKILLS_ROWS.map((row) => [...row]),
      Specialisations: Array.from({ length: DEFAULT_TABLE_ROWS }, () => ({
        1: 'Unspecialised', 2: '0', 3: '0', 4: [], 5: '0'
      })),
      Spell: [
        [
          'Counter Spell',
          '2',
          'Normal',
          '10',
          '2 x Spirit',
          'Counter Spell est un sort de défense universel contre les éléments matériels de Boréalis.',
          'Sceaux 1 - Rassemble la mana vers la main\nSceaux 2 - En position compresser la mana pour amortir le sort',
          'Fail',
          '(Fgt/10)D6 + (MP/4) Vs Energy',
          '(Fgt/10)D6 + ((MP/4)*1.25) Vs Energy',
          '(Fgt/10)D6 + ((MP/4)*1.5) Vs Energy',
          '(Fgt/10)D6 + ((MP/4)*2) Vs Energy',
          '(Fgt/10)D6 + ((MP/4)*3) Vs Energy'
        ],
        {}
      ],
      'Note du joueur': [{}],
      'DM note': [{}]
    },
    currency: { boreal: '0', fleuron: '0', fleuronRoyal: '0' },
    powerThemes: [
      {
        title: 'Power Theme 1',
        description: '',
        image: '',
        imageSettings: { width: 320, height: 420 },
        powers: [
          { name: '', description: '', roll: 'No Roll', damage: '', cost: '', charges: '' },
          { name: '', description: '', roll: 'No Roll', damage: '', cost: '', charges: '' }
        ]
      }
    ],
    imageSettings: { width: 320, height: 480 }
  }
});

function isCharacterAssigned(id, char) {
  if (char?.ownerId) return true;
  if (!state.assignments) return false;
  return Object.values(state.assignments).some((val) => {
    if (Array.isArray(val)) return val.includes(id);
    return val === id;
  });
}

function registerKnownPlayer(id, name, role) {
  if (!id) return;
  state.knownPlayers ??= {};
  const current = state.knownPlayers[id] || {};
  state.knownPlayers[id] = {
    id,
    name: name || current.name || 'Player',
    role: role || current.role || 'PLAYER',
    lastSeen: Date.now()
  };
}

function updateKnownPlayers(playerList = []) {
  state.knownPlayers ??= {};
  if (user?.id) {
    registerKnownPlayer(user.id, user.name, user.role);
  }
  (playerList || []).forEach((p) => {
    if (p?.id) {
      registerKnownPlayer(p.id, p.name, p.role);
    }
  });
}

function getAssignablePlayers(currentChar = null) {
  state.knownPlayers ??= {};
  const map = new Map();

  // 1. Current user (including DM)
  if (user && user.id) {
    map.set(user.id, {
      id: user.id,
      name: user.name || (user.role === 'GM' ? 'DM' : 'Player'),
      role: user.role || 'GM',
      isOnline: true,
      isSelf: true
    });
  }

  // 2. Currently connected party members
  (players || []).forEach((p) => {
    if (p && p.id) {
      const existing = map.get(p.id);
      map.set(p.id, {
        id: p.id,
        name: p.name || existing?.name || 'Player',
        role: p.role || existing?.role || 'PLAYER',
        isOnline: true,
        isSelf: p.id === user.id
      });
    }
  });

  // 3. Known players from state
  if (state.knownPlayers) {
    Object.values(state.knownPlayers).forEach((kp) => {
      if (kp && kp.id && !map.has(kp.id)) {
        map.set(kp.id, {
          id: kp.id,
          name: kp.name || 'Player',
          role: kp.role || 'PLAYER',
          isOnline: false,
          isSelf: kp.id === user.id
        });
      }
    });
  }

  // 4. Any assigned owner from any character in state
  Object.values(state.characters || {}).forEach((c) => {
    if (c?.ownerId && !map.has(c.ownerId)) {
      map.set(c.ownerId, {
        id: c.ownerId,
        name: c.ownerName || 'Player',
        role: 'PLAYER',
        isOnline: false,
        isSelf: c.ownerId === user.id
      });
    }
  });

  // 5. Current character's assigned owner if not yet in map
  if (currentChar?.ownerId && !map.has(currentChar.ownerId)) {
    map.set(currentChar.ownerId, {
      id: currentChar.ownerId,
      name: currentChar.ownerName || 'Player',
      role: 'PLAYER',
      isOnline: false,
      isSelf: currentChar.ownerId === user.id
    });
  }

  return Array.from(map.values()).sort((a, b) => {
    if (a.id === user.id && b.id !== user.id) return -1;
    if (b.id === user.id && a.id !== user.id) return 1;
    if (a.isOnline !== b.isOnline) return a.isOnline ? -1 : 1;
    return a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true });
  });
}

function getSortedDmCharacterEntries() {
  return Object.entries(state.characters || {}).sort(([idA, itemA], [idB, itemB]) => {
    const isAssignedA = isCharacterAssigned(idA, itemA);
    const isAssignedB = isCharacterAssigned(idB, itemB);
    if (isAssignedA !== isAssignedB) {
      return isAssignedA ? 1 : -1;
    }
    const nameA = String(itemA?.name || idA || '').trim();
    const nameB = String(itemB?.name || idB || '').trim();
    return nameA.localeCompare(nameB, undefined, { sensitivity: 'base', numeric: true });
  });
}

let tableSortState = {};
let powerThemeSortState = {};
let iniSortState = { colKey: 'order', direction: 'asc' };
let rollHistorySortState = { colKey: 'time', direction: 'desc' };

function compareValues(valA, valB, direction = 'asc') {
  if (Array.isArray(valA)) valA = valA.filter(Boolean).join(', ');
  if (Array.isArray(valB)) valB = valB.filter(Boolean).join(', ');

  if (typeof valA === 'boolean' || typeof valB === 'boolean') {
    valA = valA ? 1 : 0;
    valB = valB ? 1 : 0;
  }

  const strA = valA != null ? String(valA).trim() : '';
  const strB = valB != null ? String(valB).trim() : '';

  const emptyA = strA === '' || strA === '-' || strA === '—';
  const emptyB = strB === '' || strB === '-' || strB === '—';
  if (emptyA && emptyB) return 0;
  if (emptyA) return 1;
  if (emptyB) return -1;

  const numA = Number(strA);
  const numB = Number(strB);
  const isNumA = !isNaN(numA) && !isNaN(parseFloat(strA));
  const isNumB = !isNaN(numB) && !isNaN(parseFloat(strB));

  let cmp = 0;
  if (isNumA && isNumB) {
    cmp = numA - numB;
  } else {
    cmp = strA.localeCompare(strB, undefined, { numeric: true, sensitivity: 'base' });
  }

  return direction === 'desc' ? -cmp : cmp;
}

async function sortTable(tableName, columnIndex) {
  const headers = tables[tableName];
  if (!headers) return;
  const colName = headers[columnIndex];

  const currentSort = tableSortState[tableName];
  let direction = 'asc';
  if (currentSort && currentSort.colIndex === columnIndex) {
    direction = currentSort.direction === 'asc' ? 'desc' : 'asc';
  }
  tableSortState[tableName] = { colIndex: columnIndex, colName, direction };

  if (tableName === 'Action Types') {
    ACTION_TYPES_ROWS.sort((rowA, rowB) => {
      const valA = rowA[columnIndex];
      const valB = rowB[columnIndex];
      return compareValues(valA, valB, direction);
    });
    render();
    return;
  }

  const character = currentCharacter();
  if (!character || !canEditCurrent()) {
    render();
    return;
  }

  character.data.tables ??= {};
  let rows = character.data.tables[tableName];
  if (!Array.isArray(rows)) {
    if (rows && typeof rows === 'object') {
      rows = Object.keys(rows).sort((a, b) => Number(a) - Number(b)).map((key) => rows[key]);
    } else {
      rows = [];
    }
  }

  const sourceColumnIndex = tableName === 'Weapons' ? WEAPON_STORAGE_COLUMNS[columnIndex] : columnIndex;

  rows.sort((rowA, rowB) => {
    let valA = rowA ? rowA[sourceColumnIndex] : '';
    let valB = rowB ? rowB[sourceColumnIndex] : '';

    if (tableName === 'Specialisations') {
      if (sourceColumnIndex === 1) {
        valA = valA || 'Unspecialised';
        valB = valB || 'Unspecialised';
      } else if ([2, 3, 5].includes(sourceColumnIndex)) {
        valA = valA || '0';
        valB = valB || '0';
      }
    } else if (tableName === 'Weapons') {
      if (['Two handed?', 'Free Block', 'Combo'].includes(headers[columnIndex])) {
        valA = rowA?.[sourceColumnIndex] === true || rowA?.[sourceColumnIndex] === 'true' || rowA?.[sourceColumnIndex] === 'on';
        valB = rowB?.[sourceColumnIndex] === true || rowB?.[sourceColumnIndex] === 'true' || rowB?.[sourceColumnIndex] === 'on';
      }
    }

    return compareValues(valA, valB, direction);
  });

  character.data.tables[tableName] = rows;
  character.updatedAt = Date.now();
  state.updatedAt = Date.now();
  await save();
  render();
}

async function sortPowerThemeTable(themeIdx, colKey) {
  const character = currentCharacter();
  if (!character || !canEditCurrent()) return;
  const themes = getPowerThemes(character);
  const theme = themes[themeIdx];
  if (!theme || !Array.isArray(theme.powers)) return;

  const currentSort = powerThemeSortState[themeIdx];
  let direction = 'asc';
  if (currentSort && currentSort.colKey === colKey) {
    direction = currentSort.direction === 'asc' ? 'desc' : 'asc';
  }
  powerThemeSortState[themeIdx] = { colKey, direction };

  theme.powers.sort((pA, pB) => {
    if (colKey === 'roll') {
      const rankA = getUniversalRankVal(pA?.roll);
      const rankB = getUniversalRankVal(pB?.roll);
      if (rankA != null && rankB != null) {
        return direction === 'desc' ? rankB - rankA : rankA - rankB;
      }
    }
    const valA = pA ? pA[colKey] : '';
    const valB = pB ? pB[colKey] : '';
    return compareValues(valA, valB, direction);
  });

  character.updatedAt = Date.now();
  state.updatedAt = Date.now();
  await save();
  render();
}

function getAssignedCharacters(userId) {
  if (!userId) return [];
  return Object.entries(state.characters).filter(([id, char]) => {
    if (char.ownerId === userId) return true;
    const direct = state.assignments?.[userId];
    if (Array.isArray(direct)) return direct.includes(id);
    return direct === id;
  }).sort(([idA, itemA], [idB, itemB]) => {
    const nameA = String(itemA?.name || idA || '').trim();
    const nameB = String(itemB?.name || idB || '').trim();
    return nameA.localeCompare(nameB, undefined, { sensitivity: 'base', numeric: true });
  });
}

function currentCharacter() {
  if (user.role === 'GM') {
    if (activeCharacterId && state.characters[activeCharacterId]) {
      return state.characters[activeCharacterId];
    }
    const sorted = getSortedDmCharacterEntries();
    if (sorted.length > 0) {
      activeCharacterId = sorted[0][0];
      return sorted[0][1];
    }
    return null;
  }
  const myChars = getAssignedCharacters(user.id);
  if (!myChars.length) {
    activeCharacterId = null;
    return null;
  }
  const found = myChars.find(([id]) => id === activeCharacterId);
  if (found) return found[1];
  activeCharacterId = myChars[0][0];
  return myChars[0][1];
}

function canEditCurrent() {
  if (!currentCharacter()) return false;
  if (user.role === 'GM') return true;
  const myChars = getAssignedCharacters(user.id);
  return myChars.some(([id]) => id === activeCharacterId);
}

let manaPoolMeasureDummy = null;
function getManaPoolMeasureDummy() {
  if (!manaPoolMeasureDummy || !manaPoolMeasureDummy.isConnected) {
    manaPoolMeasureDummy = document.createElement('div');
    manaPoolMeasureDummy.id = 'mana-pool-measure-dummy';
    manaPoolMeasureDummy.style.position = 'fixed';
    manaPoolMeasureDummy.style.top = '-9999px';
    manaPoolMeasureDummy.style.left = '-9999px';
    manaPoolMeasureDummy.style.visibility = 'hidden';
    manaPoolMeasureDummy.style.pointerEvents = 'none';
    manaPoolMeasureDummy.style.whiteSpace = 'pre-wrap';
    manaPoolMeasureDummy.style.wordBreak = 'break-word';
    manaPoolMeasureDummy.style.fontFamily = "'DM Mono', monospace";
    manaPoolMeasureDummy.style.fontWeight = '700';
    manaPoolMeasureDummy.style.letterSpacing = '-0.02em';
    manaPoolMeasureDummy.style.lineHeight = '1.05';
    manaPoolMeasureDummy.style.textAlign = 'center';
    document.body.appendChild(manaPoolMeasureDummy);
  }
  return manaPoolMeasureDummy;
}

function autoFitManaPoolInput(el) {
  if (!el || el.tagName !== 'TEXTAREA') return;
  const cell = el.closest('.pool-val-top') || el.closest('.custom-mp-input-cell') || el.closest('.input-cell');
  const cellH = cell ? cell.clientHeight : el.clientHeight;
  const cellW = cell ? cell.clientWidth : el.clientWidth;
  if (!cellH || !cellW) {
    requestAnimationFrame(() => {
      if (el.isConnected) autoFitManaPoolInput(el);
    });
    return;
  }

  const dummy = getManaPoolMeasureDummy();
  const computed = window.getComputedStyle(el);
  dummy.style.fontFamily = computed.fontFamily || "'DM Mono', monospace";
  dummy.style.fontWeight = computed.fontWeight || '700';
  dummy.style.letterSpacing = computed.letterSpacing || '-0.02em';
  dummy.style.lineHeight = '1.05';

  const availW = Math.max(20, cellW - 8);
  const availH = Math.max(20, cellH - 4);
  dummy.style.width = `${availW}px`;

  let val = el.value || el.placeholder || '0';
  if (val.endsWith('\n')) {
    val += '\u200B';
  }
  dummy.textContent = val;

  const fontScale = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--font-scale')) || 1;
  const maxFont = Math.max(12, Math.round(17 * fontScale));
  const minFont = 8;

  let chosenSize = minFont;
  for (let size = maxFont; size >= minFont; size--) {
    dummy.style.fontSize = `${size}px`;
    if (dummy.offsetHeight <= availH && dummy.scrollWidth <= availW + 1) {
      chosenSize = size;
      break;
    }
  }

  dummy.style.fontSize = `${chosenSize}px`;
  const textH = dummy.offsetHeight;
  const padTop = Math.max(0, Math.floor((cellH - textH) / 2));

  el.style.boxSizing = 'border-box';
  el.style.height = '100%';
  el.style.maxHeight = '100%';
  el.style.overflow = 'hidden';
  el.style.lineHeight = '1.05';
  el.style.fontSize = `${chosenSize}px`;
  el.style.paddingTop = `${padTop}px`;
  el.style.paddingBottom = `${padTop}px`;
}

function autoResizeTextarea(el) {
  if (!el || el.tagName !== 'TEXTAREA') return;
  if (el.classList.contains('mana-pool-input')) {
    autoFitManaPoolInput(el);
    return;
  }
  el.style.height = 'auto';
  const scrollH = el.scrollHeight;
  if (scrollH > 0) {
    el.style.height = `${scrollH}px`;
  }
}

function autoResizeAllTextareas(container = app) {
  if (!container) return;
  requestAnimationFrame(() => {
    container.querySelectorAll('textarea').forEach((ta) => {
      autoResizeTextarea(ta);
    });
  });
}

function getPlayerColumnWidthsKey() {
  const playerId = user?.id || 'local-player';
  return `terranova.tableColWidths.${playerId}`;
}

function getPlayerColumnWidths(tableName) {
  try {
    const key = getPlayerColumnWidthsKey();
    const data = JSON.parse(localStorage.getItem(key) || '{}');
    return data[tableName] || {};
  } catch (e) {
    return {};
  }
}

function savePlayerColumnWidth(tableName, colName, width) {
  try {
    const key = getPlayerColumnWidthsKey();
    const data = JSON.parse(localStorage.getItem(key) || '{}');
    if (!data[tableName]) data[tableName] = {};
    if (width === null || width === undefined) {
      delete data[tableName][colName];
    } else {
      data[tableName][colName] = Math.round(width);
    }
    localStorage.setItem(key, JSON.stringify(data));
  } catch (e) {}
}

const specialisationLevels = {
  Unspecialised: { touch: '0', potential: '0', ini: '0', colors: [], defaults: [] },
  Novice: { touch: '+5', potential: '+5', ini: '+1', colors: [null], defaults: ['Quick Draw'] },
  Apprentice: { touch: '+10', potential: '+10', ini: '+2', colors: [null, 'red'] },
  Adept: { touch: '+15', potential: '+15', ini: '+3', colors: [null, 'yellow'] },
  Expert: { touch: '+20', potential: '+20', ini: '+4', colors: [null, 'yellow', 'red'], defaults: [null, null, 'Combo on naturel red'] },
  Master: { touch: '+25', potential: '+25', ini: '+5', colors: [null, 'yellow', 'red', 'dark-red'] }
};

function getSpecialisationTouchBonus(character, specialisationName) {
  const requestedName = String(specialisationName ?? '').trim();
  if (!requestedName) return 0;
  const resolvedName = requestedName.toLowerCase() === 'selected weapon'
    ? String(getSelectedWeaponDamageInfo(character)?.specName ?? '').trim()
    : requestedName;
  if (!resolvedName) return 0;

  const stored = character?.data?.tables?.Specialisations;
  const rows = Array.isArray(stored)
    ? stored
    : stored && typeof stored === 'object'
      ? Object.keys(stored).sort((a, b) => Number(a) - Number(b)).map((key) => stored[key])
      : [];
  const row = rows.find((candidate) => {
    const name = String(Array.isArray(candidate)
      ? candidate[0]
      : (candidate?.[0] ?? candidate?.Name ?? candidate?.name ?? '')).trim();
    return name && name.toLowerCase() === resolvedName.toLowerCase();
  });
  if (!row) return 0;

  const level = String(Array.isArray(row)
    ? row[1]
    : (row?.[1] ?? row?.['Actual LVL'] ?? row?.actualLvl ?? row?.level ?? '')).trim();
  const configuredBonus = specialisationLevels[level]?.touch ?? specialisationLevels.Unspecialised.touch;
  const rawBonus = Array.isArray(row)
    ? row[2]
    : (row?.[2] ?? row?.['Touch Bonus'] ?? row?.touchBonus ?? row?.touch);
  const parsedBonus = rawBonus === undefined || rawBonus === null || String(rawBonus).trim() === ''
    ? Number.NaN
    : parseInt(rawBonus, 10);
  return Number.isNaN(parsedBonus) ? parseInt(configuredBonus, 10) || 0 : parsedBonus;
}

function evaluateSafeMath(expr) {
  if (!expr || typeof expr !== 'string') return null;
  if (!/^[0-9\.\+\-\*\/\%\(\)\s]+$/.test(expr)) return null;
  try {
    const tokens = expr.match(/(?:\d+(?:\.\d*)?|\.\d+)|[()+\-*/%]/g) || [];
    if (tokens.join('') !== expr.replace(/\s+/g, '')) return null;
    let index = 0;

    function parsePrimary() {
      const token = tokens[index++];
      if (token === '+' || token === '-') {
        const value = parsePrimary();
        return token === '-' ? -value : value;
      }
      if (token === '(') {
        const value = parseExpression();
        if (tokens[index++] !== ')') throw new Error('Missing closing parenthesis');
        return value;
      }
      const value = Number(token);
      if (!Number.isFinite(value)) throw new Error('Invalid number');
      return value;
    }

    function parseTerm() {
      let value = parsePrimary();
      while (['*', '/', '%'].includes(tokens[index])) {
        const operator = tokens[index++];
        const right = parsePrimary();
        if ((operator === '/' || operator === '%') && right === 0) throw new Error('Division by zero');
        if (operator === '*') value = Math.floor(value * right);
        else if (operator === '/') value = Math.floor(value / right);
        else value %= right;
      }
      return value;
    }

    function parseExpression() {
      let value = parseTerm();
      while (tokens[index] === '+' || tokens[index] === '-') {
        const operator = tokens[index++];
        const right = parseTerm();
        value = operator === '+' ? value + right : value - right;
      }
      return value;
    }
    const val = parseExpression();
    if (index === tokens.length && Number.isFinite(val)) return val;
  } catch (e) {}
  return null;
}

function getSelectedWeaponDamageInfo(character, weaponSelector = null) {
  const st = character?.data?.stats || {};
  const numFighting = parseFloat(st.Fighting ?? st['Combat Capacity'] ?? '6') || 0;
  const numStrength = parseFloat(st.Strength ?? '6') || 0;
  const numIntuition = parseFloat(st.Intuition ?? '6') || 0;
  const numSpeed = parseFloat(st.Speed ?? st.Movement ?? '6') || 0;
  const numAgility = parseFloat(st.Agility ?? '6') || 0;

  const normalizeTableRows = (stored) => {
    if (Array.isArray(stored)) return stored;
    if (stored && typeof stored === 'object') {
      return Object.keys(stored).sort((a, b) => Number(a) - Number(b)).map((k) => stored[k]);
    }
    return [];
  };

  const rawWeapons = normalizeTableRows(character?.data?.tables?.Weapons);
  const rawSpecs = normalizeTableRows(character?.data?.tables?.Specialisations);

  let targetIdx = 0;
  if (weaponSelector !== null && weaponSelector !== undefined && weaponSelector !== '') {
    if (typeof weaponSelector === 'number') {
      targetIdx = weaponSelector;
    } else if (typeof weaponSelector === 'string') {
      const parsedNum = parseInt(weaponSelector, 10);
      if (!isNaN(parsedNum) && String(parsedNum) === weaponSelector.trim()) {
        targetIdx = parsedNum;
      } else {
        const cleanSelector = weaponSelector.replace(/^['"]|['"]$/g, '').trim().toLowerCase();
        const foundIdx = rawWeapons.findIndex((w) => {
          const name = Array.isArray(w) ? w[0] : (w?.Name ?? w?.name ?? w?.[0]);
          return String(name ?? '').trim().toLowerCase() === cleanSelector;
        });
        if (foundIdx !== -1) {
          targetIdx = foundIdx;
        } else {
          targetIdx = 0;
        }
      }
    }
  } else {
    targetIdx = character?.data?.quickAccessWeaponSlot ?? (Array.isArray(character?.data?.quickAccessWeaponSlots) ? character.data.quickAccessWeaponSlots[0] : 0);
  }

  if (targetIdx === undefined || targetIdx < 0 || (rawWeapons.length > 0 && targetIdx >= rawWeapons.length)) {
    targetIdx = 0;
  }

  const weapon = (rawWeapons.length > 0 && rawWeapons[targetIdx]) ? rawWeapons[targetIdx] : [];
  const rawWeaponName = Array.isArray(weapon) ? weapon[0] : (weapon[0] ?? weapon.Name ?? weapon.name);
  const weaponName = rawWeaponName || (rawWeapons.length > 0 ? `Weapon ${targetIdx + 1}` : 'Weapon');

  const validStats = ['Fighting', 'Strength', 'Agility', 'Endurance', 'Speed', 'Intelligence', 'Wisdom', 'Intuition', 'Psyche'];
  const validDamageBonusStats = [...validStats, 'Quality'];

  // 1. Identify specialisation name (stored at index 9 in standard table layout)
  let specName = '';
  if (weapon.Specialisation !== undefined && String(weapon.Specialisation).trim()) {
    specName = String(weapon.Specialisation).trim();
  } else if (weapon.specialisation !== undefined && String(weapon.specialisation).trim()) {
    specName = String(weapon.specialisation).trim();
  } else {
    const w9 = weapon[9] ?? weapon['9'];
    const w2 = weapon[2] ?? weapon['2'];
    const isDice9 = typeof w9 === 'string' && /^\d*\s*[dD]\s*\d+/i.test(w9.trim());
    const isStat2 = typeof w2 === 'string' && validStats.includes(w2.trim());
    const isDice2 = typeof w2 === 'string' && /^\d*\s*[dD]\s*\d+/i.test(w2.trim());

    if (w9 !== undefined && String(w9).trim() && !isDice9) {
      specName = String(w9).trim();
    } else if (w2 !== undefined && String(w2).trim() && !isStat2 && !isDice2) {
      specName = String(w2).trim();
    } else if (w9 !== undefined && String(w9).trim()) {
      specName = String(w9).trim();
    } else if (w2 !== undefined && String(w2).trim() && !isStat2) {
      specName = String(w2).trim();
    }
  }

  // 2. Find matching specialization row in Specialisations table
  const specRow = specName ? rawSpecs.find((s) => {
    if (!s) return false;
    const sName = String(Array.isArray(s) ? s[0] : (s[0] ?? s.Name ?? s.name ?? '')).trim();
    return sName !== '' && sName.toLowerCase() === specName.toLowerCase();
  }) : null;

  let specIniBonus = 0;
  let specTouchBonus = 0;
  let specPotentialBonus = 0;

  if (specRow) {
    const lvl = String(Array.isArray(specRow) ? specRow[1] : (specRow[1] ?? specRow['Actual LVL'] ?? specRow.level ?? '')).trim();
    const cfg = specialisationLevels[lvl] || specialisationLevels.Unspecialised || { touch: '0', potential: '0', ini: '0' };

    const rawIni = Array.isArray(specRow) ? specRow[5] : (specRow[5] ?? specRow['Ini Bonus'] ?? specRow.iniBonus ?? specRow.ini);
    const rawTouch = Array.isArray(specRow) ? specRow[2] : (specRow[2] ?? specRow['Touch Bonus'] ?? specRow.touchBonus ?? specRow.touch);
    const rawPot = Array.isArray(specRow) ? specRow[3] : (specRow[3] ?? specRow['Potential Bonus'] ?? specRow.potentialBonus ?? specRow.potential);

    specIniBonus = (rawIni !== undefined && rawIni !== '' && !isNaN(parseInt(rawIni, 10))) ? parseInt(rawIni, 10) : (parseInt(cfg.ini, 10) || 0);
    specTouchBonus = (rawTouch !== undefined && rawTouch !== '' && !isNaN(parseInt(rawTouch, 10))) ? parseInt(rawTouch, 10) : (parseInt(cfg.touch, 10) || 0);
    specPotentialBonus = (rawPot !== undefined && rawPot !== '' && !isNaN(parseInt(rawPot, 10))) ? parseInt(rawPot, 10) : (parseInt(cfg.potential, 10) || 0);
  }

  // 3. Touch Stat Name & Weapon Touch Bonus
  const touchStatName = (
    weapon['Touch Stat'] ||
    weapon.touchStat ||
    (weapon[1] && validStats.includes(String(weapon[1]).trim()) ? String(weapon[1]).trim() : null) ||
    (weapon[3] && validStats.includes(String(weapon[3]).trim()) ? String(weapon[3]).trim() : null) ||
    'Fighting'
  );

  const rawTouchBonus = weapon['Touch Bonus'] ?? weapon.touchBonus ?? weapon[11] ?? weapon['11'] ?? (weapon[4] !== undefined && !validStats.includes(String(weapon[4]).trim()) ? weapon[4] : '0');
  const weaponTouchBonus = parseInt(rawTouchBonus, 10) || 0;
  const rawTouchCS = weapon['Touch CS'] ?? weapon.touchCS ?? weapon[15] ?? weapon['15'] ?? 0;
  const touchCS = parseInt(rawTouchCS, 10) || 0;

  // 4. Damage Bonus Stat Name
  const damageBonusStatName = (
    weapon['Damage Bonus Stat'] ||
    weapon.damageBonusStat ||
    (weapon[2] && validDamageBonusStats.includes(String(weapon[2]).trim()) ? String(weapon[2]).trim() : null) ||
    (weapon[5] && validDamageBonusStats.includes(String(weapon[5]).trim()) ? String(weapon[5]).trim() : null) ||
    'Strength'
  );

  const rawWeaponPotentialBonus = weapon['Potential Bonus'] ?? weapon.potentialBonus ?? weapon[14] ?? weapon['14'];
  const weaponPotentialBonus = parseInt(rawWeaponPotentialBonus, 10) || 0;

  // 5. Dice string
  let diceStr = '1D10';
  if (weapon.Dice && String(weapon.Dice).trim()) {
    diceStr = String(weapon.Dice).trim();
  } else if (weapon.dice && String(weapon.dice).trim()) {
    diceStr = String(weapon.dice).trim();
  } else {
    const w6 = weapon[6] ?? weapon['6'];
    const w9 = weapon[9] ?? weapon['9'];
    if (w6 && /^\d*\s*[dD]\s*\d+/i.test(String(w6).trim())) {
      diceStr = String(w6).trim();
    } else if (w9 && /^\d*\s*[dD]\s*\d+/i.test(String(w9).trim())) {
      diceStr = String(w9).trim();
    } else if (w6 && String(w6).trim()) {
      diceStr = String(w6).trim();
    }
  }

  const twoHanded = (
    weapon['Two handed?'] === true || weapon['Two handed?'] === 'true' || weapon['Two handed?'] === 'on' ||
    weapon.twoHanded === true || weapon.twoHanded === 'true' || weapon.twoHanded === 'on' ||
    weapon[10] === true || weapon[10] === 'true' || weapon[10] === 'on' ||
    weapon['10'] === true || weapon['10'] === 'true' || weapon['10'] === 'on'
  );
  const freeBlock = (
    weapon['Free Block'] === true || weapon['Free Block'] === 'true' || weapon['Free Block'] === 'on' ||
    weapon.freeBlock === true || weapon.freeBlock === 'true' || weapon.freeBlock === 'on' ||
    weapon[16] === true || weapon[16] === 'true' || weapon[16] === 'on' ||
    weapon['16'] === true || weapon['16'] === 'true' || weapon['16'] === 'on'
  );
  const combo = (
    weapon.Combo === true || weapon.Combo === 'true' || weapon.Combo === 'on' ||
    weapon.combo === true || weapon.combo === 'true' || weapon.combo === 'on' ||
    weapon[17] === true || weapon[17] === 'true' || weapon[17] === 'on' ||
    weapon['17'] === true || weapon['17'] === 'true' || weapon['17'] === 'on'
  );

  // 6. Base and total Initiative bonuses (Intuition/10 + specIniBonus for 1st round, Speed/10 + specIniBonus for Next rounds)
  const base1stBonus = Math.floor(numIntuition / 10);
  const baseNextBonus = Math.floor(numSpeed / 10);
  const total1stBonus = base1stBonus + specIniBonus;
  const totalNextBonus = baseNextBonus + specIniBonus;

  const touchStatVal = parseFloat(st[touchStatName] ?? (touchStatName === 'Fighting' ? numFighting : (touchStatName === 'Agility' ? numAgility : '6'))) || 0;
  const totalTouchVal = touchStatVal + weaponTouchBonus + specTouchBonus;

  const fightMult = Math.max(1, Math.floor(numFighting / 10));
  const dMatch = diceStr.match(/^(\d*)\s*[dD]\s*(\d+)/);
  const baseCount = dMatch ? (parseInt(dMatch[1], 10) || 1) : 1;
  const dieSides = dMatch ? parseInt(dMatch[2], 10) : 10;
  const totalDiceCount = fightMult * baseCount;
  const finalDiceStr = `${totalDiceCount}D${dieSides}`;

  const usesLegacyWeaponLayout = Array.isArray(weapon) && (
    weapon.length > 12 ||
    (/^\d*\s*[dD]\s*\d+/i.test(String(weapon[6] ?? '').trim()) && !/^\d*\s*[dD]\s*\d+/i.test(String(weapon[9] ?? '').trim()))
  );
  const weaponQuality = Array.isArray(weapon)
    ? (usesLegacyWeaponLayout ? weapon[8] : weapon[11])
    : (weapon.Quality ?? weapon.quality ?? weapon[11] ?? weapon['11'] ?? weapon[8] ?? weapon['8']);
  const criticalMultiplierValue = Array.isArray(weapon)
    ? weapon[13]
    : (weapon['Critical Multiplier'] ?? weapon.criticalMultiplier ?? weapon[13] ?? weapon['13']);
  const parsedCriticalMultiplier = parseFloat(criticalMultiplierValue);
  const criticalMultiplier = Number.isFinite(parsedCriticalMultiplier) && parsedCriticalMultiplier > 0
    ? parsedCriticalMultiplier
    : 1.5;
  const dmgStatVal = parseFloat(damageBonusStatName === 'Quality'
    ? weaponQuality
    : (st[damageBonusStatName] ?? (damageBonusStatName === 'Strength' ? numStrength : (damageBonusStatName === 'Fighting' ? numFighting : '6')))) || 0;
  const statDmgBonus = twoHanded ? Math.floor(dmgStatVal * 1.5) : dmgStatVal;
  const totalFlatBonus = statDmgBonus + specPotentialBonus + weaponPotentialBonus;

  let damageExpr = finalDiceStr;
  if (totalFlatBonus > 0) {
    damageExpr = `${finalDiceStr} + ${totalFlatBonus}`;
  } else if (totalFlatBonus < 0) {
    damageExpr = `${finalDiceStr} - ${Math.abs(totalFlatBonus)}`;
  }

  return {
    weaponIndex: targetIdx,
    weapon,
    weaponName,
    specName,
    specRow,
    specIniBonus,
    base1stBonus,
    baseNextBonus,
    touchStatName,
    touchStatVal,
    weaponTouchBonus,
    touchCS,
    specTouchBonus,
    totalTouchVal,
    total1stBonus,
    totalNextBonus,
    damageBonusStatName,
    twoHanded,
    freeBlock,
    combo,
    diceStr,
    baseDiceCount: baseCount,
    dieSides,
    fightMult,
    totalDiceCount,
    finalDiceStr,
    weaponQuality: parseFloat(weaponQuality) || 0,
    criticalMultiplier,
    statDmgBonus,
    specPotentialBonus,
    weaponPotentialBonus,
    totalFlatBonus,
    damageExpr
  };
}

function getCharacterStatsMap(character) {
  const st = character?.data?.stats || {};
  const fgt = parseFloat(st.Fighting ?? st['Combat Capacity'] ?? '6') || 0;
  const str = parseFloat(st.Strength ?? '6') || 0;
  const agi = parseFloat(st.Agility ?? '6') || 0;
  const end = parseFloat(st.Endurance ?? '6') || 0;
  const spd = parseFloat(st.Speed ?? st.Movement ?? '6') || 0;
  const intVal = parseFloat(st.Intelligence ?? '6') || 0;
  const wis = parseFloat(st.Wisdom ?? '6') || 0;
  const intu = parseFloat(st.Intuition ?? '6') || 0;
  const psy = parseFloat(st.Psyche ?? '6') || 0;
  const cc = str + agi + end + spd;
  const mp = intVal + wis + intu + psy;
  const movement = 4 + Math.floor(spd / 10);

  const map = {
    Fighting: fgt,
    Fgt: fgt,
    Strength: str,
    Stength: str,
    Str: str,
    Agility: agi,
    Agi: agi,
    Endurance: end,
    End: end,
    Speed: spd,
    Spd: spd,
    Spe: spd,
    Intelligence: intVal,
    Intel: intVal,
    Int: intVal,
    Wisdom: wis,
    Wis: wis,
    Intuition: intu,
    Intui: intu,
    Intu: intu,
    Psyche: psy,
    Psy: psy,
    'Combat Capacity': cc,
    CC: cc,
    'Mana Pool': mp,
    MP: mp,
    Movement: movement,
    movement: movement,
    Mov: movement,
    mov: movement,
    Mvt: movement,
    mvt: movement,
    MV: movement,
    mv: movement,
    Mouvement: movement,
    mouvement: movement
  };

  const storedSpecs = character?.data?.tables?.Specialisations;
  const rawSpecs = Array.isArray(storedSpecs)
    ? storedSpecs
    : (storedSpecs && typeof storedSpecs === 'object' ? Object.values(storedSpecs) : []);

  rawSpecs.forEach((row) => {
    if (!row) return;
    const name = String(Array.isArray(row) ? row[0] : (row[0] ?? row.Name ?? row.name ?? '')).trim();
    if (!name) return;
    const lvl = String(Array.isArray(row) ? row[1] : (row[1] ?? row['Actual LVL'] ?? row.level ?? '')).trim();
    const cfg = specialisationLevels[lvl] || specialisationLevels.Unspecialised || { touch: '0', potential: '0', ini: '0' };

    const rawTouchBonus = Array.isArray(row) ? row[2] : (row[2] ?? row['Touch Bonus'] ?? row.touchBonus);
    const rawPotentialBonus = Array.isArray(row) ? row[3] : (row[3] ?? row['Potential Bonus'] ?? row.potentialBonus);
    const rawIniBonus = Array.isArray(row) ? row[5] : (row[5] ?? row['Ini Bonus'] ?? row.iniBonus);
    const tb = (rawTouchBonus !== undefined && rawTouchBonus !== '' && !isNaN(parseInt(rawTouchBonus))) ? parseInt(rawTouchBonus) : (parseInt(cfg.touch) || 0);
    const pb = (rawPotentialBonus !== undefined && rawPotentialBonus !== '' && !isNaN(parseInt(rawPotentialBonus))) ? parseInt(rawPotentialBonus) : (parseInt(cfg.potential) || 0);
    const ib = (rawIniBonus !== undefined && rawIniBonus !== '' && !isNaN(parseInt(rawIniBonus))) ? parseInt(rawIniBonus) : (parseInt(cfg.ini) || 0);

    const variations = Array.from(new Set([name, name.replace(/\s+/g, ''), name.replace(/\s+/g, '_')])).filter(Boolean);
    variations.forEach((v) => {
      map[`${v} Touch Bonus`] = tb;
      map[`${v} Potential Bonus`] = pb;
      map[`${v} Ini Bonus`] = ib;

      map[`${v}TB`] = tb;
      map[`${v} TB`] = tb;
      map[`${v}_TB`] = tb;

      map[`${v}PB`] = pb;
      map[`${v} PB`] = pb;
      map[`${v}_PB`] = pb;

      map[`${v}IB`] = ib;
      map[`${v} IB`] = ib;
      map[`${v}_IB`] = ib;
    });
  });

  const selectedWeaponInfo = getSelectedWeaponDamageInfo(character);
  const selectedWeaponSpecName = String(selectedWeaponInfo?.specName ?? '').trim();
  if (selectedWeaponSpecName) {
    const selectedSpecRow = rawSpecs.find((row) => {
      if (!row) return false;
      const name = String(Array.isArray(row) ? row[0] : (row[0] ?? row.Name ?? row.name ?? '')).trim();
      return name.toLowerCase() === selectedWeaponSpecName.toLowerCase();
    });
    if (selectedSpecRow) {
      const level = String(Array.isArray(selectedSpecRow)
        ? selectedSpecRow[1]
        : (selectedSpecRow[1] ?? selectedSpecRow['Actual LVL'] ?? selectedSpecRow.level ?? '')).trim();
      const cfg = specialisationLevels[level] || specialisationLevels.Unspecialised || { touch: '0', potential: '0', ini: '0' };
      const rawTouch = Array.isArray(selectedSpecRow)
        ? selectedSpecRow[2]
        : (selectedSpecRow[2] ?? selectedSpecRow['Touch Bonus'] ?? selectedSpecRow.touchBonus);
      const rawPotential = Array.isArray(selectedSpecRow)
        ? selectedSpecRow[3]
        : (selectedSpecRow[3] ?? selectedSpecRow['Potential Bonus'] ?? selectedSpecRow.potentialBonus);
      const rawIni = Array.isArray(selectedSpecRow)
        ? selectedSpecRow[5]
        : (selectedSpecRow[5] ?? selectedSpecRow['Ini Bonus'] ?? selectedSpecRow.iniBonus);
      const touch = rawTouch !== undefined && rawTouch !== '' && !isNaN(parseInt(rawTouch, 10))
        ? parseInt(rawTouch, 10)
        : parseInt(cfg.touch, 10) || 0;
      const potential = rawPotential !== undefined && rawPotential !== '' && !isNaN(parseInt(rawPotential, 10))
        ? parseInt(rawPotential, 10)
        : parseInt(cfg.potential, 10) || 0;
      const ini = rawIni !== undefined && rawIni !== '' && !isNaN(parseInt(rawIni, 10))
        ? parseInt(rawIni, 10)
        : parseInt(cfg.ini, 10) || 0;
      map['Selected Weapon Touch Bonus'] = touch;
      map['Selected Weapon Potential Bonus'] = potential;
      map['Selected Weapon Ini Bonus'] = ini;
    }
  }

  const weaponInfo = getSelectedWeaponDamageInfo(character);
  const dmgExpr = weaponInfo.damageExpr;

  const weaponAliases = [
    'WeaponDamage',
    'Weapon Damage',
    'Weapon_Damage',
    'weapondamage',
    'weaponDamage',
    'WEAPONDAMAGE',
    'WeaponDmg',
    'Weapon Dmg',
    'Weapon_Dmg',
    'weapondmg'
  ];

  weaponAliases.forEach((alias) => {
    map[alias] = dmgExpr;
  });

  map['WeaponFlatDamage'] = weaponInfo.totalFlatBonus;
  map['WeaponFlatBonus'] = weaponInfo.totalFlatBonus;
  map['WeaponPotentialBonus'] = weaponInfo.weaponPotentialBonus;
  map['Weapon Potential Bonus'] = weaponInfo.weaponPotentialBonus;
  map['WeaponDice'] = weaponInfo.finalDiceStr;
  map['WeaponName'] = weaponInfo.weaponName;
  map['WeaponQuality'] = weaponInfo.weaponQuality;
  map['Weapon Quality'] = weaponInfo.weaponQuality;
  map['SelectedWeaponQuality'] = weaponInfo.weaponQuality;
  map['Selected Weapon Quality'] = weaponInfo.weaponQuality;
  map['WeaponCriticalMultiplier'] = weaponInfo.criticalMultiplier;
  map['Weapon Critical Multiplier'] = weaponInfo.criticalMultiplier;
  map['SelectedWeaponCriticalMultiplier'] = weaponInfo.criticalMultiplier;
  map['Selected Weapon Critical Multiplier'] = weaponInfo.criticalMultiplier;

  const storedWeapons = character?.data?.tables?.Weapons;
  const rawWeapons = Array.isArray(storedWeapons)
    ? storedWeapons
    : (storedWeapons && typeof storedWeapons === 'object'
      ? Object.keys(storedWeapons).sort((a, b) => Number(a) - Number(b)).map((key) => storedWeapons[key])
      : []);
  rawWeapons.forEach((weapon, index) => {
    const name = String(Array.isArray(weapon) ? weapon[0] : (weapon?.Name ?? weapon?.name ?? weapon?.[0] ?? '')).trim();
    if (!name) return;
    const weaponInfoForRow = getSelectedWeaponDamageInfo(character, index);
    map[`${name} Quality`] = weaponInfoForRow.weaponQuality;
    map[`${name} Critical Multiplier`] = weaponInfoForRow.criticalMultiplier;
  });

  map._weaponInfo = weaponInfo;
  map._character = character;

  return map;
}

function getSkillTypeColor(skillType) {
  const normalizedType = String(skillType || '').trim().toLowerCase();
  if (normalizedType === 'hors-combat') return '#d9ead3';
  if (normalizedType === 'combat') return '#f4cccc';
  if (normalizedType === 'passive') return '#cfe2f3';
  if (normalizedType === 'defense') return '#0e2246';
  return '#fffdf4';
}

function getSkillFocusCostValue(character, skillRowIndex = null, focusCostOverride = quickAccessDependentFocusCost) {
  const rows = character?.data?.tables?.Skills;
  const skillRows = Array.isArray(rows)
    ? rows
    : rows && typeof rows === 'object'
      ? Object.keys(rows).sort((a, b) => Number(a) - Number(b)).map((key) => rows[key])
      : [];
  const parsedSelectedIndex = Number(character?.data?.quickAccessSkillSlot ?? 0);
  const selectedSkillIndex = Number.isInteger(parsedSelectedIndex) && parsedSelectedIndex >= 0 && parsedSelectedIndex < skillRows.length
    ? parsedSelectedIndex
    : 0;
  const parsedRowIndex = skillRowIndex === null ? selectedSkillIndex : Number(skillRowIndex);
  const focusCostRowIndex = Number.isInteger(parsedRowIndex) && parsedRowIndex >= 0 && parsedRowIndex < skillRows.length
    ? parsedRowIndex
    : 0;
  const focusCostRow = skillRows[focusCostRowIndex];
  const rawFocusCost = Array.isArray(focusCostRow)
    ? focusCostRow[5]
    : focusCostRow?.['Focus Cost'] ?? focusCostRow?.[5] ?? focusCostRow?.focusCost;
  const isDependentFocusCost = String(rawFocusCost ?? '').trim().toLowerCase() === 'depend';
  return isDependentFocusCost
    ? (focusCostRowIndex === selectedSkillIndex && focusCostOverride !== null ? focusCostOverride : 'Depend')
    : (String(rawFocusCost ?? '').trim() || '--');
}

function getCustomRollVariableMap(character, focusCostOverride = quickAccessDependentFocusCost, skillRowIndex = null) {
  const variables = { ...getCharacterStatsMap(character) };
  const numericValue = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/;
  [character?.data?.stats || {}, character?.data?.info || {}].forEach((source) => {
    Object.entries(source).forEach(([name, value]) => {
      const text = String(value ?? '').trim();
      if (name && numericValue.test(text)) variables[name] = text;
    });
  });
  const formulaReferences = [];
  const formulaSources = [];
  const usedNames = new Set(Object.keys(variables));
  const toIdentifier = (value) => String(value ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/[^A-Za-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '') || 'Value';
  const displayValue = (value) => {
    if (Array.isArray(value)) return value.map((item) => String(item ?? '').trim()).filter(Boolean).join(', ');
    if (value && typeof value === 'object') return JSON.stringify(value);
    return String(value ?? '').trim();
  };
  const isFormulaCandidate = (value) => numericValue.test(value) || /\d+\s*[dD]\s*\d+|[()+*/-]/.test(value);
  const addReference = (group, prefix, label, value, legacyName = '') => {
    const raw = displayValue(value);
    if (!raw) return;
    const baseName = `${toIdentifier(prefix)}_${toIdentifier(label)}`;
    let variableName = baseName;
    let duplicate = 2;
    while (usedNames.has(variableName)) variableName = `${baseName}_${duplicate++}`;
    usedNames.add(variableName);
    formulaReferences.push({ group, variableName, label, raw });
    if (legacyName && (isFormulaCandidate(raw) || variables[raw] !== undefined)) {
      formulaSources.push({ variableName: legacyName, raw });
    }
  };
  const normalizeRows = (stored) => Array.isArray(stored)
    ? stored
    : stored && typeof stored === 'object'
      ? Object.keys(stored).sort((a, b) => Number(a) - Number(b)).map((key) => stored[key])
      : [];
  const normalizeSelectedIndex = (tableName, index) => {
    const rows = normalizeRows(character?.data?.tables?.[tableName]);
    const parsedIndex = Number(index);
    return Number.isInteger(parsedIndex) && parsedIndex >= 0 && parsedIndex < rows.length ? parsedIndex : 0;
  };
  const selectedSkillIndex = normalizeSelectedIndex('Skills', character?.data?.quickAccessSkillSlot ?? 0);
  variables.focus_cost = getSkillFocusCostValue(character, skillRowIndex, focusCostOverride);
  const addSelectedTableRow = (group, prefix, tableName, selectedIndex, columnOrder = null) => {
    const headers = tables[tableName] || [];
    const rows = normalizeRows(character?.data?.tables?.[tableName]);
    const rowIndex = Number.isInteger(Number(selectedIndex)) && Number(selectedIndex) >= 0 && Number(selectedIndex) < rows.length
      ? Number(selectedIndex)
      : 0;
    const row = rows[rowIndex];
    if (!row) return;
    headers.forEach((header, headerIndex) => {
      const storageIndex = columnOrder ? columnOrder[headerIndex] : headerIndex;
      let value = Array.isArray(row)
        ? row[storageIndex]
        : row[header] ?? row[String(storageIndex)] ?? row[header.replace(/\s+/g, '')];
      if (tableName === 'Skills' && header === 'Focus Cost' && !String(value ?? '').trim()) {
        value = '--';
      } else if (tableName === 'Skills' && header === 'Focus Cost' &&
        String(value ?? '').trim().toLowerCase() === 'depend' && focusCostOverride !== null) {
        value = focusCostOverride;
      }
      addReference(group, prefix, header, value);
    });
    addReference(group, prefix, 'Row Index', rowIndex);
  };
  const addObjectFields = (group, prefix, object, ignored = []) => {
    if (!object || typeof object !== 'object') return;
    Object.entries(object).forEach(([key, value]) => {
      if (ignored.includes(key) || key.startsWith('_')) return;
      addReference(group, prefix, key, value);
    });
  };

  addObjectFields('Infos', 'Infos', character?.data?.info);
  if (character?.name) addReference('Infos', 'Infos', 'Character Name', character.name);
  addObjectFields('Stats', 'Stats', character?.data?.stats);
  addObjectFields('Currency', 'Currency', character?.data?.currency);
  const selectedWeaponIndex = normalizeSelectedIndex(
    'Weapons',
    character?.data?.quickAccessWeaponSlot
      ?? (Array.isArray(character?.data?.quickAccessWeaponSlots) ? character.data.quickAccessWeaponSlots[0] : 0)
  );
  addSelectedTableRow('Arme sélectionnée', 'Selected Weapon', 'Weapons', selectedWeaponIndex, [0, 12, 9, 1, 11, 15, 2, 3, 4, 5, 6, 10, 8, 13]);
  const selectedWeaponInfo = getSelectedWeaponDamageInfo(character, selectedWeaponIndex);
  addObjectFields('Arme sélectionnée', 'Selected Weapon', selectedWeaponInfo, ['weapon', 'specRow']);
  addSelectedTableRow('Compétence sélectionnée', 'Selected Skill', 'Skills', selectedSkillIndex);
  const selectedSpellIndex = normalizeSelectedIndex('Spell', character?.data?.quickAccessSpellSlot ?? 0);
  addSelectedTableRow('Sort sélectionné', 'Selected Spell', 'Spell', selectedSpellIndex);

  const storedTables = character?.data?.tables || {};
  const tableNames = new Set([...Object.keys(tables), ...Object.keys(storedTables)]);
  tableNames.forEach((tableName) => {
    const headers = tables[tableName] || [];
    const storedRows = tableName === 'Action Types'
      ? ACTION_TYPES_ROWS
      : storedTables[tableName];
    const rows = Array.isArray(storedRows)
      ? storedRows
      : storedRows && typeof storedRows === 'object'
        ? Object.keys(storedRows).sort((a, b) => Number(a) - Number(b)).map((key) => storedRows[key])
        : [];
    rows.forEach((row, rowIndex) => {
      if (!row || typeof row !== 'object') return;
      const rowName = String(Array.isArray(row) ? row[0] : (row.Name ?? row.name ?? row[0] ?? '')).trim() || `Row ${rowIndex + 1}`;
      const cells = Array.isArray(row)
        ? Object.entries(row).map(([storageIndex, value]) => {
          const index = Number(storageIndex);
          const headerIndex = tableName === 'Weapons' ? WEAPON_STORAGE_COLUMNS.indexOf(index) : index;
          const header = headers[headerIndex] || `Column ${index + 1}`;
          if (tableName === 'Skills' && rowIndex === selectedSkillIndex && header === 'Focus Cost' &&
            String(value ?? '').trim().toLowerCase() === 'depend' && focusCostOverride !== null) {
            return [header, focusCostOverride];
          }
          return [header, value];
        })
        : Object.entries(row)
          .filter(([key]) => !key.startsWith('_'))
          .map(([key, value]) => {
            const header = headers[Number(key)] || key;
            if (tableName === 'Skills' && rowIndex === selectedSkillIndex && header === 'Focus Cost' &&
              String(value ?? '').trim().toLowerCase() === 'depend' && focusCostOverride !== null) {
              return [header, focusCostOverride];
            }
            return [header, value];
          });
      if (tableName === 'Skills' && !cells.some(([header]) => header === 'Focus Cost')) {
        cells.push(['Focus Cost', '--']);
      }
      cells.forEach(([header, value]) => {
        if (tableName === 'Skills' && header === 'Focus Cost') {
          if (!String(value ?? '').trim()) {
            value = '--';
          } else if (rowIndex === selectedSkillIndex && String(value).trim().toLowerCase() === 'depend' && focusCostOverride !== null) {
            value = focusCostOverride;
          }
        }
        addReference(tableName, tableName, `${rowName} ${header}`, value, `${rowName} ${header}`);
      });
    });
  });

  (Array.isArray(character?.data?.powerThemes) ? character.data.powerThemes : []).forEach((theme, themeIndex) => {
    const themeName = String(theme?.title ?? '').trim() || `Theme ${themeIndex + 1}`;
    addObjectFields('Unique Power', `Unique Power ${themeName}`, theme, ['powers', 'image', 'imageSettings']);
    (Array.isArray(theme?.powers) ? theme.powers : []).forEach((power, powerIndex) => {
      const powerName = String(power?.name ?? '').trim() || `Power ${powerIndex + 1}`;
      addObjectFields('Unique Power', `Unique Power ${themeName} ${powerName}`, power);
      if (power?.name) {
        ['damage', 'cost', 'charges'].forEach((field) => {
          const value = power[field];
          if (value !== undefined && value !== null && String(value).trim()) {
            formulaSources.push({ variableName: `${powerName} ${field === 'damage' ? 'Damage' : field === 'cost' ? 'Cost' : 'Charges'}`, raw: displayValue(value) });
          }
        });
      }
    });
  });
  (Array.isArray(character?.data?.customManaPools) ? character.data.customManaPools : []).forEach((pool, index) => {
    const poolName = String(pool?.name ?? '').trim() || `Pool ${index + 1}`;
    addObjectFields('Stats', `Mana Pools ${poolName}`, pool, ['id', 'color']);
  });
  (Array.isArray(character?.data?.customRolls) ? character.data.customRolls : []).forEach((roll, index) => {
    const rollName = String(roll?.name ?? '').trim() || `Roll ${index + 1}`;
    addObjectFields('Custom Roll', `Custom Roll ${rollName}`, roll);
  });
  if (typeof state !== 'undefined') {
    const characterId = Object.entries(state.characters || {}).find(([id, entry]) =>
      entry === character || (character?.id && id === character.id) || (character?.name && entry?.name === character.name)
    )?.[0];
    (Array.isArray(state.rollHistory) ? state.rollHistory : [])
      .filter((roll) => (characterId && roll.characterId === characterId) || (character?.name && roll.charName === character.name))
      .forEach((roll, index) => addObjectFields('Rolls & Ini', `Rolls & Ini Roll ${index + 1}`, roll, ['id']));
    const initiative = characterId ? state.initiativeTracker?.[characterId] : null;
    if (initiative) addObjectFields('Rolls & Ini', 'Rolls & Ini Initiative', initiative, ['characterId']);
  }

  const isFormulaValue = (value) => {
    const text = String(value ?? '').trim();
    if (/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(text)) return true;
    const parsed = parseDiceAndModifiers(text);
    return Boolean(parsed?.isNumeric || (parsed?.hasDice && parsed.totalDiceCount > 0));
  };
  for (let pass = 0; pass < formulaSources.length; pass++) {
    let addedVariable = false;
    formulaSources.forEach(({ variableName, raw }) => {
      if (variables[variableName] !== undefined) return;
      const resolved = translateFormula(raw, variables);
      if (!isFormulaValue(resolved)) return;
      variables[variableName] = resolved;
      addedVariable = true;
    });
    if (!addedVariable) break;
  }
  formulaReferences.forEach(({ variableName, raw }) => {
    if (variables[raw] !== undefined) {
      variables[variableName] = variables[raw];
    } else if (isFormulaCandidate(raw)) {
      const resolved = translateFormula(raw, variables);
      variables[variableName] = isFormulaValue(resolved) ? resolved : raw;
    } else {
      variables[variableName] = raw;
    }
  });
  Object.defineProperty(variables, '_formulaReferences', { value: formulaReferences });
  return variables;
}

function getFormulaReferenceGroups(character) {
  const variables = getCustomRollVariableMap(character);
  const groups = new Map();
  [
    'Infos',
    'Stats',
    ...Object.keys(tables),
    'Rolls & Ini',
    'Currency',
    'Arme sélectionnée',
    'Compétence sélectionnée',
    'Sort sélectionné',
    'Unique Power',
    'Custom Roll',
    'Mana Pools'
  ].forEach((group) => groups.set(group, []));
  (variables._formulaReferences || []).forEach(({ group, variableName, label, raw }) => {
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group).push({ name: variableName, label, value: String(variables[variableName] ?? raw) });
  });
  const formulaNames = new Set((variables._formulaReferences || []).map(({ name }) => name));
  const calculatedEntries = Object.entries(variables)
    .filter(([name, value]) => !name.startsWith('_') && !formulaNames.has(name) && (typeof value === 'number' || typeof value === 'string'))
    .sort(([nameA], [nameB]) => nameA.localeCompare(nameB, undefined, { sensitivity: 'base' }));
  if (calculatedEntries.length) {
    groups.set('Valeurs calculées & alias', calculatedEntries.map(([name, value]) => ({
      name,
      label: name,
      value: String(value)
    })));
  }
  return Array.from(groups, ([title, entries]) => ({ title, entries }));
}

function formulaReferencePopoverHtml(character) {
  const groups = getFormulaReferenceGroups(character);
  const entryCount = groups.reduce((count, group) => count + group.entries.length, 0);
  return `<div class="formula-reference" id="formula-reference">
    <button type="button" class="formula-reference-button" aria-expanded="false" aria-controls="formula-reference-popover" aria-label="Afficher les variables utilisables dans les formules">ƒ Toutes les formules</button>
    <section class="formula-reference-popover" id="formula-reference-popover" role="region" aria-label="Variables utilisables dans les formules">
      <div class="formula-reference-heading">
        <h2>Toutes les valeurs appelables</h2>
        <p>${entryCount} valeur${entryCount === 1 ? '' : 's'} référencée${entryCount === 1 ? '' : 's'} dans les onglets du dossier. Copiez le nom de formule affiché.</p>
      </div>
      <label class="formula-reference-search-label">Rechercher
        <input type="search" class="formula-reference-search" placeholder="Onglet, valeur ou variable…" aria-label="Rechercher une variable de formule" />
      </label>
      ${groups.length ? groups.map((group) => `<section class="formula-reference-group">
        <h3>${esc(group.title)} <span>${group.entries.length}</span></h3>
        ${group.entries.length
          ? `<ul>${group.entries.map(({ name, label, value }) => `<li data-formula-reference-item><div><strong>${esc(label)}</strong><code>${esc(name)}</code></div><span>${esc(value || '—')}</span></li>`).join('')}</ul>`
          : '<p class="formula-reference-empty">Aucune valeur renseignée dans cet onglet.</p>'}
      </section>`).join('') : '<p class="formula-reference-empty">Aucune variable disponible. Sélectionnez ou complétez un dossier de personnage.</p>'}
      <p class="formula-reference-no-results" hidden>Aucune valeur ne correspond à cette recherche.</p>
    </section>
  </div>`;
}

function translateFormula(formula, stats) {
  if (!formula || typeof formula !== 'string') return '';

  const statAliases = {
    fgt: 'Fighting',
    fighting: 'Fighting',
    str: 'Strength',
    strength: 'Strength',
    stength: 'Strength',
    agi: 'Agility',
    agility: 'Agility',
    end: 'Endurance',
    endurance: 'Endurance',
    spd: 'Speed',
    speed: 'Speed',
    spe: 'Speed',
    int: 'Intelligence',
    intel: 'Intelligence',
    intelligence: 'Intelligence',
    wis: 'Wisdom',
    wisdom: 'Wisdom',
    intu: 'Intuition',
    intui: 'Intuition',
    intuition: 'Intuition',
    psy: 'Psyche',
    psyche: 'Psyche',
    cc: 'Combat Capacity',
    'combat capacity': 'Combat Capacity',
    mp: 'Mana Pool',
    'mana pool': 'Mana Pool',
    movement: 'Movement',
    mov: 'Movement',
    mvt: 'Movement',
    mv: 'Movement',
    mouvement: 'Movement',
    weapondamage: 'WeaponDamage',
    'weapon damage': 'WeaponDamage',
    weapon_damage: 'WeaponDamage',
    weapondmg: 'WeaponDamage',
    'weapon dmg': 'WeaponDamage',
    weapon_dmg: 'WeaponDamage'
  };

  let result = formula.trim();
  if (result.startsWith('=')) {
    result = result.slice(1).trim();
  }

  // Compatibility with direct Excel ROUNDDOWN formulas
  if (/ROUNDDOWN/i.test(result)) {
    result = result.replace(/ROUNDDOWN\(([^,]+),\s*\d+\)/gi, '($1)');
    result = result.replace(/\s*&\s*/g, ' ');
    result = result.replace(/"([^"]*)"/g, '$1');
  }

  // Handle Movement() function call syntax
  result = result.replace(/\b(Movement|movement|mov|mvt|mv|mouvement)\s*\(\s*\)/gi, () => {
    return stats?.Movement !== undefined ? String(stats.Movement) : '4';
  });

  // Handle WeaponDamage() or WeaponDamage(param) function call syntax
  result = result.replace(/\b(WeaponDamage|Weapon\s*Damage|Weapon_Damage|weapondamage|weapondmg|WeaponDmg)\s*\(([^)]*)\)/gi, (match, fnName, rawArgs) => {
    const arg = (rawArgs || '').trim();
    if (!arg) {
      return stats?.WeaponDamage || stats?._weaponInfo?.damageExpr || '1D10';
    }
    if (stats?._character) {
      const specific = getSelectedWeaponDamageInfo(stats._character, arg);
      return specific.damageExpr;
    }
    return stats?.WeaponDamage || stats?._weaponInfo?.damageExpr || '1D10';
  });

  result = result.replace(/\b(Selected\s*Weapon\s*Quality|SelectedWeaponQuality|Weapon\s*Quality|Weapon_Quality|WeaponQuality|Selected\s*Weapon\s*Critical\s*Multiplier|SelectedWeaponCriticalMultiplier|Weapon\s*Critical\s*Multiplier|Weapon_Critical_Multiplier|WeaponCriticalMultiplier|CriticalMultiplier)\s*\(([^)]*)\)/gi, (match, fnName, rawArgs) => {
    const arg = (rawArgs || '').trim();
    const weaponInfo = stats?._character
      ? getSelectedWeaponDamageInfo(stats._character, arg || null)
      : stats?._weaponInfo;
    if (!weaponInfo) return match;
    return /quality/i.test(fnName)
      ? String(weaponInfo.weaponQuality)
      : String(weaponInfo.criticalMultiplier);
  });

  const allKeys = Object.keys(stats).sort((a, b) => b.length - a.length);
  const escapedKeys = allKeys.map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  const baseStatPattern = 'Fighting|Fgt|Strength|Stength|Str|Agility|Agi|Endurance|End|Speed|Spd|Spe|Intelligence|Intel|Int|Wisdom|Wis|Intuition|Intui|Intu|Psyche|Psy|Combat Capacity|CC|Mana Pool|MP|Movement|Mov|Mvt|MV|Mv|Mouvement|WeaponDamage|Weapon Damage|Weapon_Damage|weapondamage|weapondmg';
  const fullPattern = escapedKeys ? `(?:${escapedKeys}|${baseStatPattern})` : baseStatPattern;
  const tokenRegex = new RegExp(`\\b(${fullPattern})\\b`, 'gi');
  const valueForFormula = (value, fallback) => {
    if (typeof value === 'number') return String(value);
    return value == null ? fallback : String(value);
  };

  function replaceStats(str) {
    let replaced = str.replace(tokenRegex, (match) => {
      const trimmed = match.trim();
      if (stats[trimmed] !== undefined) {
        return valueForFormula(stats[trimmed], match);
      }
      const lower = trimmed.toLowerCase();
      for (const k of Object.keys(stats)) {
        if (k.toLowerCase() === lower) {
          return valueForFormula(stats[k], match);
        }
      }
      const canonical = statAliases[lower] || match;
      const val = stats[canonical] ?? stats[match] ?? stats[lower.toUpperCase()];
      return valueForFormula(val, match);
    });

    // Fallback for any other [SpecName](IB|TB|PB) pattern (case-insensitive)
    replaced = replaced.replace(/\b([A-Za-z0-9_\s]+?)\s*(IB|TB|PB)\b/gi, (match, specPart, suffixPart) => {
      const cleanSpec = specPart.trim().toLowerCase().replace(/[\s_\W]+/g, '');
      const suf = suffixPart.toUpperCase();
      for (const k of Object.keys(stats)) {
        const kClean = k.toLowerCase().replace(/[\s_\W]+/g, '');
        if (kClean.endsWith(suf.toLowerCase())) {
          const kPrefix = kClean.slice(0, -suf.length);
          if (kPrefix && (kPrefix === cleanSpec || kPrefix.startsWith(cleanSpec))) {
            const val = stats[k];
            return valueForFormula(val, '0');
          }
        }
      }
      return match;
    });

    return replaced;
  }

  // Replace all stat abbreviations, specialisation identifiers and WeaponDamage with values
  result = replaceStats(result);

  // Clean spaced dice
  result = result.replace(/(\d+)\s*[dD]\s*(\d+)/g, '$1D$2');

  // Evaluate parentheses from innermost to outermost
  // Inner nested parentheses evaluate as exact floats, and outermost/standalone parentheses round down
  for (let iter = 0; iter < 10; iter++) {
    const next = result.replace(/\(([^()]+)\)/g, (match, inner, offset, fullStr) => {
      const val = evaluateSafeMath(inner);
      if (val === null) return match;

      let openBefore = 0;
      for (let i = 0; i < offset; i++) {
        if (fullStr[i] === '(') openBefore++;
        else if (fullStr[i] === ')') openBefore--;
      }
      const isDiceCount = /^\s*[dD]\s*\d+/.test(fullStr.slice(offset + match.length));

      if (isDiceCount) {
        return `(${Math.floor(val)})`;
      } else if (openBefore > 0) {
        return String(val);
      } else {
        return String(Math.floor(val));
      }
    });
    if (next === result) break;
    result = next;
  }

  // If the entire remaining string is an arithmetic expression, evaluate and floor it
  const wholeVal = evaluateSafeMath(result);
  if (wholeVal !== null) {
    return String(Math.floor(wholeVal));
  }

  result = result.replace(/\((\d+)\)\s*[dD]\s*(\d+)/g, '($1D$2)');
  return result.replace(/(\d+)\s*[dD]\s*(\d+)/g, '$1D$2');
}

function getFormulaVariableMapForPath(character, path = '') {
  const skillRowMatch = path.match(/^tables\.Skills\.(\d+)\./);
  return getCustomRollVariableMap(
    character,
    quickAccessDependentFocusCost,
    skillRowMatch ? Number(skillRowMatch[1]) : null
  );
}

function formulaCellHtml(path, value, character, variables) {
  const formulaVariables = variables || getFormulaVariableMapForPath(character, path);
  const translated = translateFormula(value, formulaVariables);
  const hasValue = Boolean(value && String(value).trim());
  const supportsAutocomplete = path.startsWith('customRolls.') || /^tables\.(Skills|Spell)\./.test(path) || /^powerThemes\.\d+\.powers\.\d+\.damage$/.test(path);
  return `<div class="formula-cell">
    <div class="formula-subline formula-input-line">
      <textarea class="cell-input formula-input${supportsAutocomplete ? ' formula-autocomplete-input' : ''}" data-path="${path}" rows="1" placeholder="Formula or text">${esc(value || '')}</textarea>
    </div>
    <div class="formula-subline formula-result-line" data-formula-result="${path}" title="Translated value">
      <span class="formula-result-text ${!hasValue ? 'formula-result-empty' : ''}">${esc(hasValue ? (translated || value) : '—')}</span>
    </div>
    ${supportsAutocomplete ? '<div class="formula-autocomplete" role="listbox" aria-label="Available formula variables"></div>' : ''}
  </div>`;
}

function editable(path, value, className = 'field-input', placeholder = '', attributes = '') {
  const isNumeric = className.includes('mana-pool-input');
  const inputModeAttr = isNumeric ? ' inputmode="numeric"' : '';
  return `<textarea class="${className}" data-path="${path}" rows="1"${inputModeAttr}${placeholder ? ` placeholder="${esc(placeholder)}"` : ''}${attributes ? ` ${attributes}` : ''}>${esc(value)}</textarea>`;
}

function editableInteger(path, value, className = 'cell-input', attributes = '') {
  return `<input type="number" class="${className}" data-path="${path}" data-integer="true" step="1" inputmode="numeric" value="${esc(value)}"${attributes ? ` ${attributes}` : ''}>`;
}

function editableDecimal(path, value, className = 'cell-input', attributes = '') {
  return `<input type="number" class="${className}" data-path="${path}" step="any" inputmode="decimal" value="${esc(value)}"${attributes ? ` ${attributes}` : ''}>`;
}

function getSkillFocusCostOptions() {
  return ['--', 'Depend', ...Array.from({ length: 50 }, (_, index) => String(index + 1))];
}

function readOnlyCell(value) {
  return `<span class="cell-readonly">${esc(value)}</span>`;
}

function editableSelect(path, value, options, className = 'cell-select', attributes = '') {
  const strVal = value == null ? '' : String(value);
  const isCustom = strVal && !options.some((opt) => String(opt) === strVal);
  const optsHtml = [
    '<option value="">-- Select --</option>',
    ...options.map((opt) => `<option value="${esc(opt)}" ${String(opt) === strVal ? 'selected' : ''}>${esc(opt)}</option>`),
    ...(isCustom ? [`<option value="${esc(strVal)}" selected>${esc(strVal)}</option>`] : [])
  ].join('');
  return `<select class="${className}" data-path="${path}" ${attributes}>${optsHtml}</select>`;
}

function armorRunesInputs(path, value, slotsCount, rowIndex) {
  const count = Math.max(0, parseInt(slotsCount) || 0);
  const values = Array.isArray(value) ? value : (typeof value === 'string' && value ? [value] : []);
  if (count === 0) {
    return `<div class="armor-runes-container" data-armor-runes-container="${rowIndex}"><span class="cell-readonly runes-empty-note">0 slots</span></div>`;
  }
  const lines = [];
  for (let i = 0; i < count; i++) {
    const val = values[i] || '';
    lines.push(
      `<div class="armor-rune-line">` +
        `<span class="armor-rune-badge">R${i + 1}</span>` +
        `<input type="text" class="cell-input rune-input" data-armor-rune-path="${path}" data-armor-rune-index="${i}" value="${esc(val)}" placeholder="Rune ${i + 1}" />` +
      `</div>`
    );
  }
  return `<div class="armor-runes-container" data-armor-runes-container="${rowIndex}">${lines.join('')}</div>`;
}

function bindArmorRuneInputs(container = app) {
  container.querySelectorAll('[data-armor-rune-path]').forEach((input) => {
    const updateRune = () => {
      const runePath = input.dataset.armorRunePath;
      const rowPath = runePath.split('.').slice(0, -1).join('.');
      const row = getPath(rowPath);
      if (!row) return;
      if (!Array.isArray(row[5])) {
        row[5] = typeof row[5] === 'string' && row[5] ? [row[5]] : [];
      }
      const idx = Number(input.dataset.armorRuneIndex);
      row[5][idx] = input.value;
      queueSave();
    };
    input.addEventListener('input', updateRune);
    input.addEventListener('blur', updateRune);
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        input.blur();
      }
    });
  });
}

function editableCheckbox(path, value, label = 'Checkbox') {
  const checked = value === true || value === 'true' || value === 'on';
  return `<label class="checkbox-cell"><input type="checkbox" data-path="${path}" data-checkbox="true" aria-label="${esc(label)}" ${checked ? 'checked' : ''}></label>`;
}

function applySpecialisationLevel(row, level) {
  const config = specialisationLevels[level];
  if (!config) return;
  row[1] = level;
  row[2] = config.touch;
  row[3] = config.potential;
  row[5] = config.ini;
  const previousEffects = Array.isArray(row[4]) ? row[4] : [row[4] || ''];
  row[4] = config.colors.map((_, index) => config.defaults?.[index] ?? previousEffects[index] ?? '');
}

function specialisationEffectInputs(path, value, level) {
  const config = specialisationLevels[level];
  const values = Array.isArray(value) ? value : [value || ''];
  if (config?.colors.length === 0) return '';
  if (!config) {
    return `<textarea class="cell-input special-effect-input" data-special-effect-path="${path}" data-special-effect-index="0" rows="1">${esc(values[0])}</textarea>`;
  }
  return config.colors.map((color, index) => `<textarea class="cell-input special-effect-input${color ? ` special-effect-${color}` : ''}" data-special-effect-path="${path}" data-special-effect-index="${index}" rows="1">${esc(values[index] || '')}</textarea>`).join('');
}

async function chooseOwlbearAsset() {
  const character = currentCharacter();
  if (!character || !canEditCurrent()) return;
  if (!OBR.isAvailable || !OBR.assets?.downloadImages) {
    promptImageUrl();
    return;
  }
  try {
    const downloads = await OBR.assets.downloadImages(false);
    if (downloads && downloads.length > 0 && downloads[0].image?.url) {
      character.data.image = downloads[0].image.url;
      await save();
      render();
    }
  } catch (err) {
    console.error('Owlbear image selection error:', err);
  }
}

async function promptImageUrl() {
  const character = currentCharacter();
  if (!character || !canEditCurrent()) return;
  const current = character.data.image || '';
  const url = window.prompt('Enter character image URL (Owlbear Cloud URL, Discord, Imgur, etc.):', current);
  if (url !== null) {
    const trimmed = url.trim();
    if (trimmed) {
      character.data.image = trimmed;
    } else {
      delete character.data.image;
    }
    await save();
    render();
  }
}

let isAddXpModalOpen = false;

function openAddXpModal() {
  const character = currentCharacter();
  if (!character || !canEditCurrent()) return;
  isAddXpModalOpen = true;
  render();
}

function closeAddXpModal() {
  if (!isAddXpModalOpen) return;
  isAddXpModalOpen = false;
  render();
}

async function applyAddExperience(amount) {
  const character = currentCharacter();
  if (!character || !canEditCurrent()) return;

  amount = Math.round(amount);
  if (isNaN(amount) || !isFinite(amount) || amount === 0) {
    closeAddXpModal();
    return;
  }

  character.data.info ??= {};
  const info = character.data.info;

  let currentToSpend = 0;
  let currentTotal = 0;

  if (info.xpToSpend !== undefined && String(info.xpToSpend).trim() !== '') {
    currentToSpend = parseInt(String(info.xpToSpend).trim(), 10) || 0;
  } else if (info.xp !== undefined && String(info.xp).trim() !== '') {
    const parts = String(info.xp).split('/');
    currentToSpend = parseInt(parts[0].trim(), 10) || 0;
  }

  if (info.xpTotal !== undefined && String(info.xpTotal).trim() !== '') {
    currentTotal = parseInt(String(info.xpTotal).trim(), 10) || 0;
  } else if (info.xp !== undefined && String(info.xp).trim() !== '') {
    const parts = String(info.xp).split('/');
    if (parts.length === 2) {
      currentTotal = parseInt(parts[1].trim(), 10) || 0;
    }
  }

  const newToSpend = Math.max(0, currentToSpend + amount);
  const newTotal = Math.max(0, currentTotal + amount);

  info.xpToSpend = String(newToSpend);
  info.xpTotal = String(newTotal);

  isAddXpModalOpen = false;
  await save();
  render();
}

function addXpModalHtml(character) {
  if (!isAddXpModalOpen || !character) return '';
  const info = character.data?.info || {};

  let currentToSpend = 0;
  let currentTotal = 0;

  if (info.xpToSpend !== undefined && String(info.xpToSpend).trim() !== '') {
    currentToSpend = parseInt(String(info.xpToSpend).trim(), 10) || 0;
  } else if (info.xp !== undefined && String(info.xp).trim() !== '') {
    const parts = String(info.xp).split('/');
    currentToSpend = parseInt(parts[0].trim(), 10) || 0;
  }

  if (info.xpTotal !== undefined && String(info.xpTotal).trim() !== '') {
    currentTotal = parseInt(String(info.xpTotal).trim(), 10) || 0;
  } else if (info.xp !== undefined && String(info.xp).trim() !== '') {
    const parts = String(info.xp).split('/');
    if (parts.length === 2) {
      currentTotal = parseInt(parts[1].trim(), 10) || 0;
    }
  }

  return `<div class="modal-backdrop" id="xp-modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="xp-modal-title">
    <div class="xp-modal" id="xp-modal-dialog">
      <div class="xp-modal-header">
        <h2 class="xp-modal-title" id="xp-modal-title">Add Experience (XP)</h2>
        <button type="button" class="xp-modal-close" id="xp-modal-close-btn" title="Close dialog">&times;</button>
      </div>
      <div class="xp-modal-body">
        <div class="xp-modal-current">
          <div class="xp-modal-current-item">
            <span class="xp-modal-current-label">Current To Spend</span>
            <span class="xp-modal-current-val">${currentToSpend}</span>
          </div>
          <div class="xp-modal-current-item">
            <span class="xp-modal-current-label">Current Total</span>
            <span class="xp-modal-current-val">${currentTotal}</span>
          </div>
        </div>
        <div class="xp-modal-info">Amount will be added to both "To spend" and "Total".</div>
        <div class="xp-modal-presets">
          <button type="button" class="xp-preset-btn" data-xp-preset="10">+10</button>
          <button type="button" class="xp-preset-btn" data-xp-preset="25">+25</button>
          <button type="button" class="xp-preset-btn" data-xp-preset="50">+50</button>
          <button type="button" class="xp-preset-btn" data-xp-preset="100">+100</button>
          <button type="button" class="xp-preset-btn" data-xp-preset="250">+250</button>
          <button type="button" class="xp-preset-btn" data-xp-preset="500">+500</button>
        </div>
        <input type="number" id="xp-modal-amount-input" class="xp-modal-input" placeholder="Enter amount of XP (e.g. 50)" step="1" inputmode="numeric" />
      </div>
      <div class="xp-modal-footer">
        <button type="button" class="toolbar-button secondary" id="xp-modal-cancel-btn">Cancel</button>
        <button type="button" class="toolbar-button" id="xp-modal-submit-btn">Add XP</button>
      </div>
    </div>
  </div>`;
}

function dependentSkillRollModalHtml() {
  if (!pendingDependentSkillRoll) return '';
  const statOptions = stats.map((stat) => `<option value="${esc(stat)}">${esc(stat)}</option>`).join('');
  const needsStat = pendingDependentSkillRoll.statIsDependent;
  const needsFocusCost = pendingDependentSkillRoll.focusCostIsDependent;
  return `<div class="modal-backdrop" id="dependent-skill-roll-backdrop" role="dialog" aria-modal="true" aria-labelledby="dependent-skill-roll-title">
    <div class="xp-modal" id="dependent-skill-roll-dialog" style="max-width: 360px;">
      <div class="xp-modal-header">
        <h2 class="xp-modal-title" id="dependent-skill-roll-title">${needsStat && needsFocusCost ? 'Skill Roll Details' : needsStat ? 'Choose Roll Stat' : 'Enter Focus Cost'}</h2>
        <button type="button" class="xp-modal-close" id="dependent-skill-roll-close" title="Close dialog">&times;</button>
      </div>
      <div class="xp-modal-body">
        <div class="xp-modal-info">${esc(pendingDependentSkillRoll.name)}${needsStat ? ' requires a roll stat.' : ''}${needsFocusCost ? ' Enter the focus cost for this roll.' : ''}</div>
        ${needsStat ? `<label for="dependent-skill-roll-stat">Roll using:</label>
        <select id="dependent-skill-roll-stat" class="xp-modal-input">${statOptions}</select>` : ''}
        ${needsFocusCost ? `<label for="dependent-skill-roll-focus-cost">Focus cost (integer):</label>
        <input id="dependent-skill-roll-focus-cost" class="xp-modal-input" type="number" min="0" step="1" inputmode="numeric" value="${esc(quickAccessDependentFocusCost ?? '')}" required>` : ''}
      </div>
      <div class="xp-modal-footer">
        <button type="button" class="toolbar-button secondary" id="dependent-skill-roll-cancel">Cancel</button>
        <button type="button" class="toolbar-button" id="dependent-skill-roll-submit">Roll</button>
      </div>
    </div>
  </div>`;
}

function actionTotalRollModalHtml() {
  if (!pendingActionTotalRoll) return '';
  return `<div class="modal-backdrop" id="action-total-roll-backdrop" role="dialog" aria-modal="true" aria-labelledby="action-total-roll-title">
    <div class="xp-modal" id="action-total-roll-dialog" style="max-width: 390px;">
      <div class="xp-modal-header">
        <h2 class="xp-modal-title" id="action-total-roll-title">Action Total Roll (${esc(pendingActionTotalRoll.formatted)})</h2>
        <button type="button" class="xp-modal-close" id="action-total-roll-close" title="Close dialog">&times;</button>
      </div>
      <div class="xp-modal-body">
        <div class="xp-modal-info">
          Jet de <strong>Fighting</strong> (${pendingActionTotalRoll.fighting} &rarr; ${esc(pendingActionTotalRoll.rankName)}) :<br>
          Blanc / Vert = <strong>${pendingActionTotalRoll.roundDown}</strong> (Round Down) &bull; Jaune+ = <strong>${pendingActionTotalRoll.roundUp}</strong> (Round Up)
          <div class="action-total-karma-hint">Karma actuel : <strong>${esc(pendingActionTotalRoll.karma)}</strong> &bull; Cible Jaune : Vert = 1 Karma, Blanc = 2 Karma</div>
        </div>
        <div class="action-total-modal-choices">
          <button type="button" class="action-total-choice-btn bg-gray" id="action-total-roll-no-karma">No Karma</button>
          <button type="button" class="action-total-choice-btn bg-yellow" id="action-total-roll-yellow-karma">Yellow (Karma)</button>
        </div>
      </div>
      <div class="xp-modal-footer">
        <button type="button" class="toolbar-button secondary" id="action-total-roll-cancel">Cancel</button>
      </div>
    </div>
  </div>`;
}

let isAddManaPoolModalOpen = false;

function openAddManaPoolModal() {
  const character = currentCharacter();
  if (!character || !canEditCurrent()) return;
  isAddManaPoolModalOpen = true;
  render();
}

function closeAddManaPoolModal() {
  if (!isAddManaPoolModalOpen) return;
  isAddManaPoolModalOpen = false;
  render();
}

async function createCustomManaPool(colorInput) {
  const character = currentCharacter();
  if (!character || !canEditCurrent()) return;
  const resolvedColor = resolveManaPoolColor(colorInput || 'purple');
  character.data.customManaPools ??= [];
  character.data.customManaPools.push({
    id: Date.now().toString(),
    name: 'Mana Pool',
    value: '0',
    color: resolvedColor
  });
  character.updatedAt = Date.now();
  state.updatedAt = Date.now();
  isAddManaPoolModalOpen = false;
  await save();
  render();
}

function addManaPoolModalHtml() {
  if (!isAddManaPoolModalOpen) return '';
  const presets = [
    { label: 'Purple', color: '#d9d2e9' },
    { label: 'Blue', color: '#cfe2f3' },
    { label: 'Red', color: '#f4cccc' },
    { label: 'Green', color: '#b6d7a8' },
    { label: 'Yellow', color: '#fff2cc' },
    { label: 'Orange', color: '#fce5cd' },
    { label: 'Cyan', color: '#d0e0e3' },
    { label: 'Pink', color: '#ead1dc' }
  ];

  return `
    <div class="modal-backdrop" id="mana-pool-modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="mana-pool-modal-title">
      <div class="xp-modal" id="mana-pool-modal-dialog" style="max-width: 360px;">
        <div class="xp-modal-header">
          <h2 class="xp-modal-title" id="mana-pool-modal-title">New Mana Pool</h2>
          <button type="button" class="xp-modal-close" id="mana-pool-modal-close-btn" title="Close dialog">&times;</button>
        </div>
        <div class="xp-modal-body" style="padding: 16px; display: flex; flex-direction: column; gap: 14px;">
          <div style="font-size: calc(12px * var(--font-scale, 1)); font-weight: 600; color: #1a1e1b;">
            What color for this Mana Pool?
          </div>
          <div class="mana-pool-presets-grid" style="display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px;">
            ${presets.map((p) => `
              <button type="button" class="mana-pool-preset-chip" data-mp-preset-color="${p.color}" style="background-color: ${p.color}; border: 1px solid #7a7e77; border-radius: 3px; padding: 6px 4px; font: 600 calc(11px * var(--font-scale, 1)) 'DM Mono', monospace; color: #1a1e1b; cursor: pointer; text-align: center;">
                ${p.label}
              </button>
            `).join('')}
          </div>
          <div style="display: flex; gap: 8px; align-items: center;">
            <input type="text" id="mana-pool-modal-color-input" class="field-input" value="purple" placeholder="Enter color or #hex..." style="flex: 1; padding: 6px 8px; font-family: 'DM Mono', monospace; font-size: calc(12px * var(--font-scale, 1));" />
            <input type="color" id="mana-pool-modal-color-picker" value="#d9d2e9" style="width: 38px; height: 32px; padding: 1px; border: 1px solid #7a7e77; cursor: pointer; border-radius: 3px;" title="Pick color" />
          </div>
          <div style="display: flex; justify-content: flex-end; gap: 8px; margin-top: 4px;">
            <button type="button" class="toolbar-button secondary" id="mana-pool-modal-cancel-btn">Cancel</button>
            <button type="button" class="toolbar-button" id="mana-pool-modal-confirm-btn">Add Mana Pool</button>
          </div>
        </div>
      </div>
    </div>
  `;
}

let isImportSheetModalOpen = false;
let importSheetStatus = { type: '', message: '' };
let isImportingSheet = false;

function openImportSheetModal() {
  const character = currentCharacter();
  if (!character || !canEditCurrent()) return;
  isImportSheetModalOpen = true;
  importSheetStatus = { type: '', message: '' };
  isImportingSheet = false;
  render();
}

function closeImportSheetModal() {
  if (!isImportSheetModalOpen) return;
  isImportSheetModalOpen = false;
  importSheetStatus = { type: '', message: '' };
  isImportingSheet = false;
  render();
}

async function fetchSheetDataFromUrl(url) {
  const exportUrl = convertGoogleSheetUrlToXlsx(url);
  // Try proxy endpoint first
  try {
    const proxyUrl = `${CLOUD_API_BASE}/api/fetch-sheet?url=${encodeURIComponent(exportUrl)}`;
    const res = await fetch(proxyUrl);
    if (res.ok) {
      return await res.arrayBuffer();
    }
  } catch (e) {
    console.warn('[Importer] Proxy fetch failed, attempting direct fetch...', e);
  }

  // Fallback to direct fetch
  try {
    const directRes = await fetch(exportUrl);
    if (directRes.ok) {
      return await directRes.arrayBuffer();
    }
    throw new Error(`HTTP ${directRes.status}: ${directRes.statusText}`);
  } catch (err) {
    throw new Error(`Impossible de télécharger la feuille (${err.message}). Assurez-vous que le document est partagé avec le lien (« Tous les utilisateurs disposant du lien peuvent consulter »), ou téléchargez-le en fichier .xlsx.`);
  }
}

async function handleImportSpreadsheetData(dataBuffer, fillBlanksOnly = true) {
  try {
    isImportingSheet = true;
    importSheetStatus = { type: 'loading', message: 'Analyse et importation du classeur en cours...' };
    render();

    const workbook = readWorkbookFromData(dataBuffer);
    if (!workbook || !workbook.SheetNames || workbook.SheetNames.length === 0) {
      throw new Error('Le fichier ne contient aucune feuille de calcul valide.');
    }

    const importedData = parseWorkbookToCharacterData(workbook);
    const character = currentCharacter();
    if (!character) {
      throw new Error('Aucune fiche de personnage active.');
    }

    // Merge character data (skipping images, completing blanks)
    mergeCharacterData(character, importedData, { fillBlanksOnly, skipImages: true });
    
    // Save to storage and cloud
    await save();

    const skillsCount = importedData.tables?.Skills?.length || 0;
    const spellsCount = importedData.tables?.Spell?.length || 0;
    const statsCount = Object.keys(importedData.stats || {}).length;

    importSheetStatus = {
      type: 'success',
      message: `Fiche mise à jour ! (${statsCount} stats, ${skillsCount} compétences, ${spellsCount} sorts traités).`
    };
    isImportingSheet = false;
    render();

    setTimeout(() => {
      if (isImportSheetModalOpen && importSheetStatus.type === 'success') {
        closeImportSheetModal();
      }
    }, 2000);
  } catch (err) {
    console.error('Import spreadsheet error:', err);
    isImportingSheet = false;
    importSheetStatus = {
      type: 'error',
      message: `Erreur : ${err.message}`
    };
    render();
  }
}

function importSheetModalHtml(character) {
  if (!isImportSheetModalOpen || !character) return '';

  const statusHtml = importSheetStatus.message ? `
    <div class="import-sheet-status status-${importSheetStatus.type}">
      ${importSheetStatus.type === 'loading' ? '<span class="import-spinner"></span>' : ''}
      <span class="import-status-text">${esc(importSheetStatus.message)}</span>
    </div>
  ` : '';

  return `<div class="modal-backdrop" id="import-sheet-modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="import-sheet-modal-title">
    <div class="xp-modal import-sheet-modal" id="import-sheet-modal-dialog">
      <div class="xp-modal-header">
        <h2 class="xp-modal-title" id="import-sheet-modal-title">📊 Remplir la Fiche (Google Sheets / Excel)</h2>
        <button type="button" class="xp-modal-close" id="import-sheet-close-btn" title="Fermer">&times;</button>
      </div>
      <div class="import-modal-body">
        <div class="import-modal-target">
          Fiche cible : <strong>${esc(character.name || 'Personnage actuel')}</strong>
        </div>

        <!-- Option 1: Google Sheets Link -->
        <div class="import-section">
          <label class="import-section-title" for="gsheet-url-input">1. Lien Google Sheets</label>
          <div class="import-input-row">
            <input type="url" id="gsheet-url-input" class="xp-modal-input gsheet-url-input" placeholder="https://docs.google.com/spreadsheets/d/.../edit" ${isImportingSheet ? 'disabled' : ''} />
            <button type="button" class="toolbar-button" id="gsheet-submit-btn" ${isImportingSheet ? 'disabled' : ''}>Importer Lien</button>
          </div>
          <div class="import-tip">💡 Le document doit être accessible en lecture (<em>« Tous les utilisateurs disposant du lien peuvent consulter »</em>).</div>
        </div>

        <div class="import-divider"><span>OU</span></div>

        <!-- Option 2: XLSX File -->
        <div class="import-section">
          <label class="import-section-title">2. Fichier Excel (.xlsx / .xls)</label>
          <div class="import-dropzone" id="xlsx-dropzone">
            <input type="file" id="xlsx-file-input" accept=".xlsx, .xls" style="display: none;" />
            <div class="dropzone-icon">📁</div>
            <div class="dropzone-text">Glissez-déposez votre fichier Excel ici ou</div>
            <button type="button" class="toolbar-button secondary" id="xlsx-browse-btn" ${isImportingSheet ? 'disabled' : ''}>Parcourir un fichier .xlsx</button>
          </div>
        </div>

        <!-- Options -->
        <div class="import-options-box">
          <label class="import-option-label">
            <input type="checkbox" id="fill-blanks-only-checkbox" checked />
            <span><strong>Compléter les blancs</strong> (si une compétence ou un sort existe déjà, seuls les champs vides sont complétés)</span>
          </label>
          <div class="import-note">
            ⚠️ <em>L'insertion d'images est ignorée afin de préserver ou ajouter vos portraits manuellement.</em>
          </div>
        </div>

        ${statusHtml}
      </div>
      <div class="xp-modal-footer">
        <button type="button" class="toolbar-button secondary" id="import-sheet-cancel-btn" ${isImportingSheet ? 'disabled' : ''}>Fermer</button>
      </div>
    </div>
  </div>`;
}

function ensureMountRow(character, mountIndex) {
  if (!character.data.tables) character.data.tables = {};
  if (!Array.isArray(character.data.tables.Monture)) {
    character.data.tables.Monture = [];
  }
  while (character.data.tables.Monture.length <= mountIndex) {
    character.data.tables.Monture.push({});
  }
}

function getMountImage(character, mountIndex) {
  const row = character.data?.tables?.Monture?.[mountIndex];
  if (!row) return '';
  return row.image || row[5] || '';
}

function setMountImage(character, mountIndex, url) {
  ensureMountRow(character, mountIndex);
  const row = character.data.tables.Monture[mountIndex];
  if (Array.isArray(row)) {
    row[5] = url;
  }
  row.image = url;
}

function removeMountImage(character, mountIndex) {
  const row = character.data?.tables?.Monture?.[mountIndex];
  if (!row) return;
  delete row.image;
  delete row[5];
}

async function chooseOwlbearAssetForMount(mountIndex) {
  const character = currentCharacter();
  if (!character || !canEditCurrent()) return;
  if (!OBR.isAvailable || !OBR.assets?.downloadImages) {
    promptMountImageUrl(mountIndex);
    return;
  }
  try {
    const downloads = await OBR.assets.downloadImages(false);
    if (downloads && downloads.length > 0 && downloads[0].image?.url) {
      setMountImage(character, mountIndex, downloads[0].image.url);
      await save();
      render();
    }
  } catch (err) {
    console.error('Owlbear mount image selection error:', err);
  }
}

async function promptMountImageUrl(mountIndex) {
  const character = currentCharacter();
  if (!character || !canEditCurrent()) return;
  const current = getMountImage(character, mountIndex);
  const url = window.prompt('Enter mount image URL (Owlbear Cloud URL, Discord, Imgur, etc.):', current);
  if (url !== null) {
    const trimmed = url.trim();
    if (trimmed) {
      setMountImage(character, mountIndex, trimmed);
    } else {
      removeMountImage(character, mountIndex);
    }
    await save();
    render();
  }
}

function monturePage(character) {
  const storedRows = character.data.tables?.Monture;
  let rows = Array.isArray(storedRows)
    ? storedRows
    : storedRows && typeof storedRows === 'object'
      ? Object.keys(storedRows).sort((a, b) => Number(a) - Number(b)).map((key) => storedRows[key])
      : [{}];

  if (rows.length === 0) {
    rows = [{}];
  }
  character.data.tables.Monture = rows;

  return `<section class="monture-page">
    <div class="monture-list">
      ${rows.map((row, mountIndex) => {
        const image = row.image || row[5] || '';
        const imgSettings = row.imageSettings || { width: 320, height: 380 };
        const widthVal = imgSettings.width || 320;
        const heightVal = imgSettings.height || 380;
        const mountName = row[0] || (rows.length > 1 ? `Monture ${mountIndex + 1}` : 'Monture & Compagnon');

        return `<div class="mount-card" data-mount-card="${mountIndex}">
          <div class="mount-header"><span class="mount-header-icon">✦</span><span>${esc(mountName)}</span></div>
          <div class="grid-sheet info-layout mount-layout" style="--portrait-width: ${widthVal}px; --portrait-height: ${heightVal}px;">
            <div class="portrait-column">
              <div class="character-image mount-image ${image ? 'has-image' : ''}" data-mount-image-container="${mountIndex}" tabindex="0" role="button" aria-label="Mount image">
                ${image ? `
                  <img src="${esc(image)}" alt="Mount image" class="character-image-preview" />
                  <div class="image-overlay">
                    <div class="image-overlay-actions">
                      ${OBR.isAvailable ? `<button type="button" class="img-btn" data-mount-owlbear-btn="${mountIndex}">Owlbear Cloud</button>` : ''}
                      <button type="button" class="img-btn" data-mount-url-btn="${mountIndex}">Lien URL</button>
                    </div>
                    <button type="button" class="image-remove-btn" data-mount-remove-btn="${mountIndex}" title="Supprimer l'image">&times;</button>
                  </div>
                ` : `
                  <div class="empty-image-placeholder">
                    <div class="placeholder-crest">
                      <img src="/boreali-fleur-de-lys.svg" alt="Emblème de Boréalis" class="placeholder-crest-img" />
                    </div>
                    <span class="image-label">Portrait de Monture / Compagnon</span>
                    <div class="image-choice-buttons">
                      ${OBR.isAvailable ? `<button type="button" class="img-choice-btn" data-mount-owlbear-btn="${mountIndex}">Owlbear Cloud</button>` : ''}
                      <button type="button" class="img-choice-btn" data-mount-url-btn="${mountIndex}">Lien URL</button>
                    </div>
                  </div>
                `}
                <div class="image-corner-handle" data-mount-corner-handle="${mountIndex}" title="Redimensionner le cadre"></div>
              </div>
              <div class="mount-actions">
                <button type="button" class="add-row mount-action-btn" data-add-mount title="Ajouter une nouvelle monture">+ Ajouter Monture</button>
                <button type="button" class="delete-row mount-action-btn" data-delete-mount="${mountIndex}" title="Supprimer cette monture">Supprimer Monture</button>
              </div>
            </div>
            <div class="info-fields">
              <label class="field-row"><span class="field-label">Nom</span>${editable(`tables.Monture.${mountIndex}.0`, row[0] || '', 'field-input', 'Nom de la monture')}</label>
              <label class="field-row"><span class="field-label">Type / Espèce</span>${editable(`tables.Monture.${mountIndex}.1`, row[1] || '', 'field-input', 'Type (ex: Cheval Boréalien, Loup Blanc...)')}</label>
              <label class="field-row"><span class="field-label">Vitesse</span>${editable(`tables.Monture.${mountIndex}.2`, row[2] || '', 'field-input', 'Vitesse de déplacement')}</label>
              <label class="field-row"><span class="field-label">Armure</span>${editable(`tables.Monture.${mountIndex}.3`, row[3] || '', 'field-input', 'Valeur d\'armure')}</label>
              <label class="field-row tall"><span class="field-label">Notes & Capacités</span>${editable(`tables.Monture.${mountIndex}.4`, row[4] || '', 'field-input', 'Notes, harnachement, capacités spéciales...')}</label>
            </div>
          </div>
        </div>`;
      }).join('')}
    </div>
  </section>`;
}

const universalChartRollOptions = [
  { value: 'No Roll', label: 'No Roll', rankVal: null, code: '' },
  { value: 'Shift 0', label: 'Shift 0 (0)', rankVal: 0, code: '0' },
  { value: 'Feeble', label: 'Feeble (Fe - 2)', rankVal: 2, code: 'Fe' },
  { value: 'Poor', label: 'Poor (Pr - 4)', rankVal: 4, code: 'Pr' },
  { value: 'Typical', label: 'Typical (Ty - 6)', rankVal: 6, code: 'Ty' },
  { value: 'Good', label: 'Good (Gd - 10)', rankVal: 10, code: 'Gd' },
  { value: 'Excelent', label: 'Excelent (Ex - 20)', rankVal: 20, code: 'Ex' },
  { value: 'Remarkable', label: 'Remarkable (Rm - 30)', rankVal: 30, code: 'Rm' },
  { value: 'Incredible', label: 'Incredible (In - 40)', rankVal: 40, code: 'In' },
  { value: 'Amazing', label: 'Amazing (Am - 50)', rankVal: 50, code: 'Am' },
  { value: 'Monstrous', label: 'Monstrous (Mn - 75)', rankVal: 75, code: 'Mn' },
  { value: 'Unearthly', label: 'Unearthly (Un - 100)', rankVal: 100, code: 'Un' },
  { value: 'Shift X', label: 'Shift X (X - 150)', rankVal: 150, code: 'X' },
  { value: 'Shift Y', label: 'Shift Y (Y - 250)', rankVal: 250, code: 'Y' },
  { value: 'Shift Z', label: 'Shift Z (Z - 500)', rankVal: 500, code: 'Z' },
  { value: 'Class 1000', label: 'Class 1000 (1000)', rankVal: 1000, code: '1000' },
  { value: 'Class 3000', label: 'Class 3000 (3000)', rankVal: 3000, code: '3000' },
  { value: 'Class 5000', label: 'Class 5000 (5000)', rankVal: 5000, code: '5000' },
  { value: 'Beyond', label: 'Beyond (∞)', rankVal: 10000, code: 'B' }
];

function getUniversalRankVal(rollStr) {
  if (!rollStr || rollStr === 'No Roll' || rollStr === '—' || rollStr === '-') return null;
  const match = universalChartRollOptions.find(
    (opt) => opt.value.toLowerCase() === rollStr.toLowerCase() ||
             opt.label.toLowerCase() === rollStr.toLowerCase() ||
             opt.label.toLowerCase().startsWith(rollStr.toLowerCase()) ||
             (opt.code && opt.code.toLowerCase() === rollStr.toLowerCase())
  );
  if (match && match.rankVal !== null) return match.rankVal;
  const statRank = statRankRanges.find(
    (r) => r.name.toLowerCase() === rollStr.toLowerCase() ||
           r.code.toLowerCase() === rollStr.toLowerCase()
  );
  if (statRank) {
    const valIdx = statRank.colIndex;
    const num = parseFloat(chartRankValues[valIdx]);
    return !isNaN(num) ? num : statRank.min;
  }
  return null;
}

function getPowerThemes(character) {
  if (!character || !character.data) return [];
  if (Array.isArray(character.data.powerThemes)) {
    return character.data.powerThemes;
  }

  // Check legacy tables['Unique Power']
  const legacyRows = character.data.tables?.['Unique Power'];
  if (Array.isArray(legacyRows) && legacyRows.length > 0) {
    const migratedTheme = {
      title: 'Unique Powers',
      description: '',
      image: '',
      imageSettings: { width: 320, height: 420 },
      powers: legacyRows.map((r) => ({
        name: r[0] || '',
        description: r[1] || '',
        roll: r[3] || 'No Roll',
        cost: r[2] || '',
        charges: r[4] || ''
      }))
    };
    character.data.powerThemes = [migratedTheme];
    return character.data.powerThemes;
  }

  const defaultTheme = {
    title: 'Power Theme 1',
    description: '',
    image: '',
    imageSettings: { width: 320, height: 420 },
    powers: [
      { name: '', description: '', roll: 'No Roll', damage: '', cost: '', charges: '' },
      { name: '', description: '', roll: 'No Roll', damage: '', cost: '', charges: '' }
    ]
  };
  character.data.powerThemes = [defaultTheme];
  return character.data.powerThemes;
}

function getThemeImage(character, themeIndex) {
  const themes = getPowerThemes(character);
  return themes[themeIndex]?.image || '';
}

function setThemeImage(character, themeIndex, url) {
  const themes = getPowerThemes(character);
  if (themes[themeIndex]) {
    themes[themeIndex].image = url;
  }
}

function removeThemeImage(character, themeIndex) {
  const themes = getPowerThemes(character);
  if (themes[themeIndex]) {
    delete themes[themeIndex].image;
  }
}

async function chooseOwlbearAssetForTheme(themeIndex) {
  const character = currentCharacter();
  if (!character || !canEditCurrent()) return;
  if (!OBR.isAvailable || !OBR.assets?.downloadImages) {
    promptThemeImageUrl(themeIndex);
    return;
  }
  try {
    const downloads = await OBR.assets.downloadImages(false);
    if (downloads && downloads.length > 0 && downloads[0].image?.url) {
      setThemeImage(character, themeIndex, downloads[0].image.url);
      await save();
      render();
    }
  } catch (err) {
    console.error('Owlbear power theme image selection error:', err);
  }
}

async function promptThemeImageUrl(themeIndex) {
  const character = currentCharacter();
  if (!character || !canEditCurrent()) return;
  const current = getThemeImage(character, themeIndex);
  const url = window.prompt('Enter power theme image URL (Owlbear Cloud URL, Discord, Imgur, etc.):', current);
  if (url !== null) {
    const trimmed = url.trim();
    if (trimmed) {
      setThemeImage(character, themeIndex, trimmed);
    } else {
      removeThemeImage(character, themeIndex);
    }
    await save();
    render();
  }
}

function uniquePowerPage(character) {
  const themes = getPowerThemes(character);

  return `<section class="unique-power-page">
    <div class="unique-power-top-bar">
      <h2 class="section-title" style="margin: 0;">Pouvoirs Uniques &amp; Flux Arcaniques</h2>
      <button type="button" class="toolbar-button add-theme-top-btn" data-add-power-theme title="Ajouter un nouveau Thème de Pouvoir">+ Nouveau Thème</button>
    </div>
    ${rollResultBannerHtml()}
    <div class="power-themes-list">
      ${themes.map((theme, themeIdx) => {
        const image = theme.image || '';
        const imgSettings = theme.imageSettings || { width: 320, height: 420 };
        const widthVal = imgSettings.width || 320;
        const heightVal = imgSettings.height || 420;
        const powers = Array.isArray(theme.powers) ? theme.powers : [];
        const themeTitle = theme.title || (themes.length > 1 ? `Thème de Pouvoir ${themeIdx + 1}` : 'Thème de Pouvoir');
        const currentPowerSort = powerThemeSortState[themeIdx];
        const renderPowerTh = (colKey, label, className) => {
          const isSorted = currentPowerSort && currentPowerSort.colKey === colKey;
          const sortDir = isSorted ? currentPowerSort.direction : null;
          const sortClass = isSorted ? ` sort-active sort-${sortDir}` : '';
          const sortIcon = isSorted
            ? (sortDir === 'asc' ? '<span class="sort-icon sort-asc" title="Tri croissant">▲</span>' : '<span class="sort-icon sort-desc" title="Tri décroissant">▼</span>')
            : '<span class="sort-icon sort-none" title="Cliquer pour trier">⇅</span>';
          return `<th class="${className} sortable-header${sortClass}" data-sort-power-theme="${themeIdx}" data-power-col="${colKey}" title="Cliquer pour trier par ${esc(label)}"><span class="th-content">${esc(label)}${sortIcon}</span></th>`;
        };

        return `<div class="power-theme-card" data-theme-card="${themeIdx}">
          <div class="grid-sheet info-layout power-theme-layout" style="--portrait-width: ${widthVal}px; --portrait-height: ${heightVal}px;">
            <div class="portrait-column">
              <div class="character-image power-theme-image ${image ? 'has-image' : ''}" data-theme-image-container="${themeIdx}" tabindex="0" role="button" aria-label="Power Theme image">
                ${image ? `
                  <img src="${esc(image)}" alt="Power theme image" class="character-image-preview" />
                  <div class="image-overlay">
                    <div class="image-overlay-actions">
                      ${OBR.isAvailable ? `<button type="button" class="img-btn" data-theme-owlbear-btn="${themeIdx}">Owlbear Cloud</button>` : ''}
                      <button type="button" class="img-btn" data-theme-url-btn="${themeIdx}">Lien URL</button>
                    </div>
                    <button type="button" class="image-remove-btn" data-theme-remove-btn="${themeIdx}" title="Supprimer l'illustration">&times;</button>
                  </div>
                ` : `
                  <div class="empty-image-placeholder">
                    <div class="placeholder-crest">
                      <img src="/boreali-fleur-de-lys.svg" alt="Emblème de Boréalis" class="placeholder-crest-img" />
                    </div>
                    <span class="image-label">Illustration du Flux Arcanique</span>
                    <div class="image-choice-buttons">
                      ${OBR.isAvailable ? `<button type="button" class="img-choice-btn" data-theme-owlbear-btn="${themeIdx}">Owlbear Cloud</button>` : ''}
                      <button type="button" class="img-choice-btn" data-theme-url-btn="${themeIdx}">Lien URL</button>
                    </div>
                  </div>
                `}
                <div class="image-corner-handle" data-theme-corner-handle="${themeIdx}" title="Redimensionner le cadre"></div>
              </div>
            </div>
            <div class="power-theme-details">
              <div class="power-theme-header">
                <div class="power-theme-title-container">
                  <span class="power-theme-title-tag">TITRE DU FLUX / THÈME</span>
                  <input type="text" class="power-theme-title-input" data-path="powerThemes.${themeIdx}.title" value="${esc(theme.title || '')}" placeholder="Titre du Pouvoir (ex: Électromancie, Cryomancie, Flux d'Air...)" />
                </div>
                <button type="button" class="delete-row power-theme-delete-btn" data-delete-power-theme="${themeIdx}" title="Supprimer ce Thème">Supprimer Thème</button>
              </div>

              <div class="power-theme-desc-wrap">
                <span class="power-theme-desc-tag">Description &amp; Principes du Flux Arcanique</span>
                <textarea class="field-input power-theme-desc-input" data-path="powerThemes.${themeIdx}.description" rows="2" placeholder="Saisir la description, l'histoire ou les lois arcaniques de ce pouvoir...">${esc(theme.description || '')}</textarea>
              </div>

              <div class="table-wrap power-table-wrap">
                <table class="sheet-table sheet-table-unique-powers">
                  <thead>
                    <tr>
                      ${renderPowerTh('name', 'Nom du Pouvoir', 'col-p-name')}
                      ${renderPowerTh('description', 'Description', 'col-p-desc')}
                      ${renderPowerTh('roll', 'Jet Universel', 'col-p-roll')}
                      <th class="col-p-damage">Damage</th>
                      ${renderPowerTh('cost', 'Coût Mana/Focus', 'col-p-cost')}
                      ${renderPowerTh('charges', 'Charges / Utilisation', 'col-p-charges')}
                      <th class="col-p-rollbtn" style="text-align: center;">Lancer</th>
                      <th class="col-p-damage-roll" style="text-align: center;">Roll damage</th>
                      <th class="row-actions col-p-delete" style="text-align: center;">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${powers.map((power, pIdx) => {
                      const rollVal = power.roll || 'No Roll';
                      const isRollActive = rollVal && rollVal !== 'No Roll' && rollVal !== '—' && rollVal !== '-';
                      const rollOptionsHtml = universalChartRollOptions.map((opt) => {
                        const isSelected = (opt.value === rollVal) || (opt.label === rollVal) || (opt.value.toLowerCase() === rollVal.toLowerCase());
                        return `<option value="${esc(opt.value)}" ${isSelected ? 'selected' : ''}>${esc(opt.label)}</option>`;
                      }).join('');

                      return `<tr>
                        <td class="col-p-name">
                          <textarea class="cell-input" data-path="powerThemes.${themeIdx}.powers.${pIdx}.name" rows="1" placeholder="Nom du Pouvoir">${esc(power.name || '')}</textarea>
                        </td>
                        <td class="col-p-desc">
                          <textarea class="cell-input" data-path="powerThemes.${themeIdx}.powers.${pIdx}.description" rows="1" placeholder="Effet & description du sort/capacité">${esc(power.description || '')}</textarea>
                        </td>
                        <td class="col-p-roll">
                          <select class="cell-input cell-select power-roll-select" data-path="powerThemes.${themeIdx}.powers.${pIdx}.roll" data-theme-idx="${themeIdx}" data-power-idx="${pIdx}">
                            ${rollOptionsHtml}
                          </select>
                        </td>
                        <td class="col-p-damage">
                          ${formulaCellHtml(`powerThemes.${themeIdx}.powers.${pIdx}.damage`, power.damage || '', character)}
                        </td>
                        <td class="col-p-cost">
                          <textarea class="cell-input" data-path="powerThemes.${themeIdx}.powers.${pIdx}.cost" rows="1" placeholder="Coût (Mana / Focus)">${esc(power.cost || '')}</textarea>
                        </td>
                        <td class="col-p-charges">
                          <textarea class="cell-input" data-path="powerThemes.${themeIdx}.powers.${pIdx}.charges" rows="1" placeholder="Charges / Jour">${esc(power.charges || '')}</textarea>
                        </td>
                        <td class="col-p-rollbtn" style="text-align: center;">
                          ${isRollActive ? `
                            <button type="button" class="power-roll-btn power-roll-btn-active" data-roll-power-theme="${themeIdx}" data-roll-power-idx="${pIdx}" title="Lancer ${esc(power.name || 'Pouvoir')} (${esc(rollVal)}) sur la Table Universelle">🎲 Lancer</button>
                          ` : `
                            <button type="button" class="power-roll-btn power-roll-btn-disabled" disabled title="Sélectionnez un rang dans la colonne Jet Universel pour activer le lancer">🎲 Lancer</button>
                          `}
                        </td>
                        <td class="col-p-damage-roll" style="text-align: center;">
                          <button type="button" class="power-roll-btn power-roll-btn-active" data-roll-power-damage-theme="${themeIdx}" data-roll-power-damage-idx="${pIdx}" title="Roll damage for ${esc(power.name || `Power ${pIdx + 1}`)}">🎲 Roll damage</button>
                          <span class="power-damage-roll-error" role="status" aria-live="polite"></span>
                        </td>
                        <td class="row-actions col-p-delete" style="text-align: center;">
                          <button type="button" class="delete-row" data-delete-power-row="${themeIdx}.${pIdx}" title="Supprimer cette ligne">Supprimer</button>
                        </td>
                      </tr>`;
                    }).join('')}
                  </tbody>
                </table>
              </div>

              <div class="power-theme-actions">
                <button type="button" class="add-row add-power-btn" data-add-power-row="${themeIdx}">+ Ajouter un Pouvoir</button>
              </div>
            </div>
          </div>
        </div>`;
      }).join('')}
    </div>
  </section>`;
}

function infoPage(character) {
  const info = character.data.info;
  const image = character.data.image || '';
  const imgSettings = character.data.imageSettings || { width: 320, height: 480 };
  const widthVal = imgSettings.width || 320;
  const heightVal = imgSettings.height || 480;

  let xpToSpend = info.xpToSpend;
  let xpTotal = info.xpTotal;
  if (xpToSpend === undefined && xpTotal === undefined && info.xp !== undefined) {
    const parts = String(info.xp).split('/');
    if (parts.length === 2) {
      xpToSpend = parts[0].trim();
      xpTotal = parts[1].trim();
    } else {
      xpToSpend = info.xp;
      xpTotal = '';
    }
  }

  return `<div class="grid-sheet info-layout" style="--portrait-width: ${widthVal}px; --portrait-height: ${heightVal}px;">
    <div class="portrait-column">
      <div class="character-image ${image ? 'has-image' : ''}" id="character-image-container" tabindex="0" role="button" aria-label="Character portrait">
        ${image ? `
          <img src="${esc(image)}" alt="Character Portrait" class="character-image-preview" />
          <div class="image-overlay">
            <div class="image-overlay-actions">
              ${OBR.isAvailable ? '<button type="button" class="img-btn" id="owlbear-asset-btn">Owlbear Cloud</button>' : ''}
              <button type="button" class="img-btn" id="image-url-btn">Lien URL</button>
            </div>
            <button type="button" class="image-remove-btn" id="remove-image-btn" title="Supprimer l'image">&times;</button>
          </div>
        ` : `
          <div class="empty-image-placeholder">
            <div class="placeholder-crest">
              <img src="/boreali-fleur-de-lys.svg" alt="Emblème de Boréalis" class="placeholder-crest-img" />
            </div>
            <span class="image-label">Portrait du Personnage</span>
            <div class="image-choice-buttons">
              ${OBR.isAvailable ? '<button type="button" class="img-choice-btn" id="owlbear-asset-btn">Owlbear Cloud</button>' : ''}
              <button type="button" class="img-choice-btn" id="image-url-btn">Lien URL</button>
            </div>
          </div>
        `}
        <div class="image-corner-handle" id="image-corner-handle" title="Redimensionner le cadre"></div>
      </div>
    </div>
    <div class="info-fields">
      ${infoFields.map(([label, key], index) => {
        if (key === 'xp') {
          return `<div class="field-row xp-split-row">
            <span class="field-label">${label}</span>
            <div class="xp-split-inputs">
              <button type="button" class="add-xp-btn" id="add-xp-btn" title="Attribuer de l'expérience" ${!canEditCurrent() ? 'disabled' : ''}>+ XP</button>
              <div class="xp-cell">
                <span class="xp-cell-tag">À dépenser</span>
                ${editable('info.xpToSpend', xpToSpend || '', 'field-input xp-input', '0')}
              </div>
              <div class="xp-cell">
                <span class="xp-cell-tag">Total</span>
                ${editable('info.xpTotal', xpTotal || '', 'field-input xp-input', '0')}
              </div>
            </div>
          </div>`;
        }
        return `<label class="field-row${index === infoFields.length - 1 ? ' tall' : ''}"><span class="field-label">${label}</span>${editable(`info.${key}`, info[key] || '', 'field-input')}</label>`;
      }).join('')}
    </div>
  </div>`;
}

const pendingStatRolls = new Map();
let activeRollResult = null;
let lastPlayedSoundRollId = null;

function playCritSound(outcomeType, rollId = null) {
  if (rollId && lastPlayedSoundRollId === rollId) {
    return;
  }
  if (rollId) {
    lastPlayedSoundRollId = rollId;
  }

  let soundUrl = null;
  if (outcomeType === 'crit-fail' || outcomeType === 'crit_fail') {
    soundUrl = sadhornUrl;
  } else if (outcomeType === 'crit-success' || outcomeType === 'crit_success') {
    soundUrl = wowUrl;
  }

  if (!soundUrl) return;

  try {
    const audio = new Audio(soundUrl);
    audio.volume = 0.85;
    const playPromise = audio.play();
    if (playPromise !== undefined) {
      playPromise.catch((err) => {
        console.warn('Audio playback was prevented by browser policy or error:', err);
      });
    }
  } catch (err) {
    console.warn('Audio playback initialization failed:', err);
  }
}

function playNaturalRollCritSound(roll, rollId) {
  if (roll === 1) {
    playCritSound('crit-fail', rollId);
  } else if (roll === 100) {
    playCritSound('crit-success', rollId);
  }
}

const playedWrongSoundIds = new Set();

function playWrongAnswerSound(broadcast = true, soundId = null) {
  const effectiveSoundId = soundId || `wrong_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
  if (playedWrongSoundIds.has(effectiveSoundId)) return false;
  playedWrongSoundIds.add(effectiveSoundId);
  if (playedWrongSoundIds.size > 50) {
    const oldest = playedWrongSoundIds.values().next().value;
    if (oldest) playedWrongSoundIds.delete(oldest);
  }

  try {
    const audio = new Audio(wrongAnswerUrl);
    audio.volume = 0.75;
    const playPromise = audio.play();
    if (playPromise !== undefined) {
      playPromise.catch((err) => {
        console.warn('Wrong answer audio playback was prevented by browser policy or error:', err);
      });
    }
  } catch (err) {
    console.warn('Wrong answer audio playback initialization failed:', err);
  }

  if (broadcast && OBR.isAvailable && OBR.broadcast) {
    Promise.resolve().then(async () => {
      let playerId = user?.id || 'local-player';
      let playerName = user?.name || 'Joueur';
      try {
        playerId = await OBR.player.getId();
        playerName = (await OBR.player.getName()) || playerName;
      } catch (e) {}
      try {
        await OBR.broadcast.sendMessage('terranova/sound-effect', {
          sound: 'wrong-answer',
          soundId: effectiveSoundId,
          playerId,
          playerName,
          timestamp: Date.now()
        }, { destination: 'ALL' });
      } catch (e) {}
    });
  }
  return true;
}

function rollResultBannerHtml() {
  if (!activeRollResult) {
    return `<div class="roll-result-banner banner-idle">
      <div class="roll-result-info">
        <div class="roll-result-title roll-scroll-viewport">
          <span class="roll-scroll-track">
            <span class="roll-char-name">Dernier jet</span>
          </span>
        </div>
        <div class="roll-result-detail roll-scroll-viewport">
          <span class="roll-scroll-track">Aucun jet de dé effectué pour le moment</span>
        </div>
      </div>
      <div class="roll-result-outcome outcome-idle">
        <span class="roll-scroll-viewport"><span class="roll-scroll-track">En attente</span></span>
      </div>
    </div>`;
  }

  if (activeRollResult.type === 'damage') {
    const bonusStr = activeRollResult.flatBonus >= 0 ? `+ ${activeRollResult.flatBonus}` : `- ${Math.abs(activeRollResult.flatBonus)}`;
    const diceDetail = activeRollResult.formulaRollGroups?.length
      ? `${formatFormulaRollGroups(activeRollResult.formulaRollGroups)} ${bonusStr}`
      : activeRollResult.individualRolls?.length
        ? `${activeRollResult.diceStr} (${activeRollResult.individualRolls.join(' + ')}) ${bonusStr}`
        : `${activeRollResult.diceStr} ${bonusStr}`;
    const multiplierDetail = activeRollResult.multiplier !== 1 ? ` x ${activeRollResult.multiplier}` : '';
    const outcomeText = `${activeRollResult.multiplier > 1 ? 'Critical Damage' : activeRollResult.multiplier < 1 ? 'Half Damage' : 'Damage'}: ${activeRollResult.total}`;
    return `<div class="roll-result-banner banner-red">
      <div class="roll-result-info">
        <div class="roll-result-title roll-scroll-viewport">
          <span class="roll-scroll-track">
            <span class="roll-char-name">${esc(activeRollResult.charName)}</span>
            <span class="roll-stat-tag">Damage &bull; <strong>${esc(activeRollResult.label)}</strong></span>
          </span>
        </div>
        <div class="roll-result-detail roll-scroll-viewport">
          <span class="roll-scroll-track">${diceDetail}${multiplierDetail} = <strong class="roll-score-num">${activeRollResult.total}</strong></span>
        </div>
      </div>
      <div class="roll-result-outcome outcome-red">
        <span class="roll-scroll-viewport"><span class="roll-scroll-track">${esc(outcomeText)}</span></span>
      </div>
      <button type="button" class="roll-result-close" id="dismiss-roll-result" title="Dismiss result">&times;</button>
    </div>`;
  }

  if (activeRollResult.type === 'initiative') {
    const bonusStr = activeRollResult.bonus > 0 ? `+ ${activeRollResult.bonus}` : (activeRollResult.bonus < 0 ? `- ${Math.abs(activeRollResult.bonus)}` : '');
    return `<div class="roll-result-banner banner-green">
      <div class="roll-result-info">
        <div class="roll-result-title roll-scroll-viewport">
          <span class="roll-scroll-track">
            <span class="roll-char-name">${esc(activeRollResult.charName)}</span>
            <span class="roll-stat-tag">Initiative &bull; <strong>${esc(activeRollResult.label)}</strong> (Bonus: <strong>${activeRollResult.bonus >= 0 ? `+${activeRollResult.bonus}` : activeRollResult.bonus}</strong>)</span>
          </span>
        </div>
        <div class="roll-result-detail roll-scroll-viewport">
          <span class="roll-scroll-track">1D12 (${activeRollResult.d12 ?? activeRollResult.total - activeRollResult.bonus}) ${bonusStr} = <strong class="roll-score-num">${activeRollResult.total}</strong></span>
        </div>
      </div>
      <div class="roll-result-outcome outcome-green">
        <span class="roll-scroll-viewport"><span class="roll-scroll-track">Initiative: ${activeRollResult.total}</span></span>
      </div>
      <button type="button" class="roll-result-close" id="dismiss-roll-result" title="Dismiss result">&times;</button>
    </div>`;
  }

  if (activeRollResult.type === 'effect') {
    return `<div class="roll-result-banner banner-${activeRollResult.colorTone || 'green'}">
      <div class="roll-result-info">
        <div class="roll-result-title roll-scroll-viewport">
          <span class="roll-scroll-track">
            <span class="roll-char-name">${esc(activeRollResult.charName)}</span>
            <span class="roll-stat-tag">Effect &bull; <strong>${esc(activeRollResult.label)}</strong></span>
          </span>
        </div>
        <div class="roll-result-detail roll-scroll-viewport">
          <span class="roll-scroll-track">${esc(activeRollResult.outcomeLabel)}</span>
        </div>
      </div>
      <div class="roll-result-outcome outcome-${activeRollResult.colorTone || 'green'}">
        <span class="roll-scroll-viewport"><span class="roll-scroll-track">${esc(activeRollResult.outcomeLabel)}</span></span>
      </div>
      <button type="button" class="roll-result-close" id="dismiss-roll-result" title="Dismiss result">&times;</button>
    </div>`;
  }

  const targetTag = activeRollResult.targetTier && activeRollResult.targetTier !== 'standard'
    ? `<span class="roll-target-tag">Target: <strong>${activeRollResult.targetTier.toUpperCase()}</strong> ${typeof activeRollResult.karmaCost === 'number' ? `&bull; Karma Cost: <strong>${activeRollResult.karmaCost}</strong>` : ''}</span>`
    : '';

  const csTag = typeof activeRollResult.columnShift === 'number' && activeRollResult.columnShift !== 0
    ? ` <span class="roll-cs-tag">[CS: <strong>${activeRollResult.columnShift > 0 ? '+' + activeRollResult.columnShift : activeRollResult.columnShift}</strong>]</span>`
    : '';

  return `<div class="roll-result-banner banner-${activeRollResult.colorTone}">
    <div class="roll-result-info">
      <div class="roll-result-title roll-scroll-viewport">
        <span class="roll-scroll-track">
          <span class="roll-char-name">${esc(activeRollResult.charName)}</span>
          <span class="roll-stat-tag">${esc(activeRollResult.statName)} (Value: <strong>${activeRollResult.statValue}</strong> &rarr; Rank: <strong>${esc(activeRollResult.rankName)}</strong>)${csTag}</span>
          ${targetTag}
        </span>
      </div>
      <div class="roll-result-detail roll-scroll-viewport">
        <span class="roll-scroll-track">D100 Roll: <strong class="roll-score-num">${activeRollResult.roll}</strong>${activeRollResult.rollMode && typeof activeRollResult.originalRoll === 'number' ? ` <span>(Effet ${activeRollResult.rollMode === 'chance' ? 'Chance' : 'Malchance'}: ${activeRollResult.originalRoll} → ${activeRollResult.roll})</span>` : ''}</span>
      </div>
    </div>
    <div class="roll-result-outcome outcome-${activeRollResult.colorTone}">
      <span class="roll-scroll-viewport"><span class="roll-scroll-track">${esc(activeRollResult.outcomeLabel)}</span></span>
    </div>
    <button type="button" class="roll-result-close" id="dismiss-roll-result" title="Dismiss result">&times;</button>
  </div>`;
}

function updateRollBannerOverflow() {
  app.querySelectorAll('.roll-result-banner .roll-scroll-viewport').forEach((viewport) => {
    const track = viewport.querySelector('.roll-scroll-track');
    if (!track) return;
    track.classList.remove('is-scrolling');
    track.style.removeProperty('--roll-scroll-dist');
    track.style.removeProperty('--roll-scroll-duration');
    const overflow = Math.ceil(track.scrollWidth - viewport.clientWidth);
    if (overflow > 2) {
      const durationSec = Math.max(4, Math.min(18, overflow / 35 + 2.5));
      track.style.setProperty('--roll-scroll-dist', `-${overflow}px`);
      track.style.setProperty('--roll-scroll-duration', `${durationSec.toFixed(2)}s`);
      track.classList.add('is-scrolling');
      viewport.title = track.textContent.trim();
    } else {
      viewport.removeAttribute('title');
    }
  });
}

let rollFilter = 'all';

function addRollToHistory(roll) {
  state.rollHistory ??= [];
  const existingIdx = state.rollHistory.findIndex((r) => r.id && r.id === roll.id);
  if (existingIdx !== -1) {
    state.rollHistory[existingIdx] = roll;
  } else {
    state.rollHistory.unshift(roll);
    if (state.rollHistory.length > 250) {
      state.rollHistory = state.rollHistory.slice(0, 250);
    }
  }
  queueSave(300);
}

const resetInitiativeRollIds = new Set();

function getCharacterStatSum(character) {
  const st = character?.data?.stats || {};
  const fighting = parseFloat(st.Fighting ?? st['Combat Capacity'] ?? '6') || 0;
  const strength = parseFloat(st.Strength ?? '6') || 0;
  const agility = parseFloat(st.Agility ?? '6') || 0;
  const endurance = parseFloat(st.Endurance ?? '6') || 0;
  const speed = parseFloat(st.Speed ?? st.Movement ?? '6') || 0;
  const intelligence = parseFloat(st.Intelligence ?? '6') || 0;
  const wisdom = parseFloat(st.Wisdom ?? '6') || 0;
  const intuition = parseFloat(st.Intuition ?? '6') || 0;
  const psyche = parseFloat(st.Psyche ?? '6') || 0;
  return fighting + strength + agility + endurance + speed + intelligence + wisdom + intuition + psyche;
}

function isBlockSkillName(name) {
  const normalizedName = String(name || '').trim().toLowerCase();
  return /\b(block|blocage)\b/.test(normalizedName);
}

function isCounterStrikeSkillName(name) {
  const normalizedName = String(name || '').trim().toLowerCase();
  return /\b(counter[\s-]*strike|counter[\s-]*attack|contre[\s-]*attaque)\b/.test(normalizedName);
}

function isDefensiveActionName(name, skillType = '') {
  const normalizedType = String(skillType || '').trim().toLowerCase();
  if (normalizedType === 'defense' || normalizedType === 'défense') return true;
  const normalizedName = String(name || '').trim().toLowerCase();
  return /\b(block|blocage|dodge|esquive|parry|pary|parade)\b/.test(normalizedName);
}

function parseActionCostType(actionType, { kind = '', name = '', skillType = '', isOpportunityAttack = false, isFreeBlock = false, isCombo = false, hasTempCounterStrikeFree = false } = {}) {
  if (kind === 'weapon-attack') {
    if (isCombo) return 'combo';
    return isOpportunityAttack ? 'free' : 'full';
  }
  if (kind === 'skill' && isFreeBlock && isBlockSkillName(name)) {
    return 'free-block';
  }
  if (kind === 'skill' && hasTempCounterStrikeFree && isCounterStrikeSkillName(name)) {
    return 'free';
  }
  const normalized = String(actionType || '').trim().toLowerCase();
  if (normalized) {
    if (normalized.includes('free') || normalized.includes('libre')) return 'free';
    if (normalized === 'normal' || normalized.includes('full') || normalized.includes('compl')) return 'full';
  }
  if (kind === 'skill' && isDefensiveActionName(name, skillType)) {
    return 'full';
  }
  return null;
}

function getRemainingActionInfo(character, costType) {
  const metaByCost = {
    full: { field: 'FullRestante', label: 'Full' },
    free: { field: 'FreeRestante', label: 'Free' },
    'free-block': { field: 'FreeBlock', label: 'Free Block' },
    combo: { field: 'Combo', label: 'Combo' }
  };
  const meta = metaByCost[costType];
  if (!meta) {
    return { required: false, available: true, remaining: null, field: null, label: null };
  }
  const remaining = parseInt(character?.data?.stats?.[meta.field], 10);
  const safeRemaining = Number.isFinite(remaining) ? remaining : 0;
  return {
    required: true,
    available: safeRemaining > 0,
    remaining: safeRemaining,
    field: meta.field,
    label: meta.label
  };
}

function consumeCharacterAction(character, costType) {
  const fieldByCost = {
    full: 'FullRestante',
    free: 'FreeRestante',
    'free-block': 'FreeBlock',
    combo: 'Combo'
  };
  const field = fieldByCost[costType];
  if (!character || !field) return null;
  character.data ??= {};
  character.data.stats ??= {};
  const current = parseInt(character.data.stats[field], 10);
  const safeCurrent = Number.isFinite(current) ? current : 0;
  const next = Math.max(0, safeCurrent - 1);
  character.data.stats[field] = String(next);
  character.updatedAt = Date.now();
  state.updatedAt = Date.now();
  queueSave(300);
  return { field, previous: safeCurrent, next };
}

function refundCharacterAction(character, costType) {
  const fieldByCost = {
    full: 'FullRestante',
    free: 'FreeRestante',
    'free-block': 'FreeBlock',
    combo: 'Combo'
  };
  const field = fieldByCost[costType];
  if (!character || !field) return null;
  character.data ??= {};
  character.data.stats ??= {};
  const current = parseInt(character.data.stats[field], 10);
  const safeCurrent = Number.isFinite(current) ? current : 0;
  const next = safeCurrent + 1;
  character.data.stats[field] = String(next);
  character.updatedAt = Date.now();
  state.updatedAt = Date.now();
  queueSave(300);
  return { field, previous: safeCurrent, next };
}

function expireTempCounterStrikeFreeAction(character) {
  if (!character?.data?.tempCounterStrikeFreeAction) return false;
  character.data.tempCounterStrikeFreeAction = false;
  character.data.stats ??= {};
  const current = parseInt(character.data.stats.FreeRestante, 10);
  const safeCurrent = Number.isFinite(current) ? current : 0;
  character.data.stats.FreeRestante = String(Math.max(0, safeCurrent - 1));
  character.updatedAt = Date.now();
  state.updatedAt = Date.now();
  queueSave(300);
  return true;
}

function applyCritical100ActionEffects(character, actionMeta) {
  if (!character || !actionMeta) return null;
  character.data ??= {};
  character.data.stats ??= {};

  if (actionMeta.kind === 'skill' && actionMeta.isDefense) {
    const refunded = actionMeta.actionCostType ? refundCharacterAction(character, actionMeta.actionCostType) : null;
    let grantedTempFree = false;
    if (!character.data.tempCounterStrikeFreeAction) {
      const currentFree = parseInt(character.data.stats.FreeRestante, 10);
      const safeFree = Number.isFinite(currentFree) ? currentFree : 0;
      character.data.stats.FreeRestante = String(safeFree + 1);
      character.data.tempCounterStrikeFreeAction = true;
      grantedTempFree = true;
    }
    character.updatedAt = Date.now();
    state.updatedAt = Date.now();
    queueSave(300);
    const parts = [];
    if (refunded) parts.push('Action défensive remboursée');
    if (grantedTempFree) parts.push('+1 Free (Counter Strike)');
    return {
      type: 'defense-crit-100',
      refunded,
      grantedTempFree,
      summary: parts.join(' & ') || '+1 Free (Counter Strike)'
    };
  }

  if (actionMeta.kind === 'weapon-attack' || (actionMeta.kind === 'skill' && actionMeta.isCounterStrike)) {
    const grantedFull = refundCharacterAction(character, 'full');
    return {
      type: 'attack-crit-100',
      grantedFull,
      summary: '+1 Full Action'
    };
  }

  if (actionMeta.kind === 'spell') {
    if (!actionMeta.actionCostType) return null;
    const refunded = refundCharacterAction(character, actionMeta.actionCostType);
    return {
      type: 'spell-crit-100',
      refunded,
      summary: 'Action remboursée'
    };
  }

  return null;
}

function grantWeaponComboIfEligible(character) {
  if (!character) return false;
  character.data ??= {};
  if (character.data.comboGrantedThisRound) return false;
  const weaponInfo = getSelectedWeaponDamageInfo(character);
  if (!weaponInfo?.combo) return false;
  character.data.stats ??= {};
  const current = parseInt(character.data.stats.Combo, 10);
  const safeCurrent = Number.isFinite(current) ? current : 0;
  character.data.stats.Combo = String(safeCurrent + 1);
  character.data.comboGrantedThisRound = true;
  character.updatedAt = Date.now();
  state.updatedAt = Date.now();
  queueSave(300);
  return true;
}

function resetActionTotalRollForCharacter(characterId, charName = null, rollId = null) {
  if (rollId && resetInitiativeRollIds.has(rollId)) return false;
  const charEntry = Object.entries(state.characters).find(
    ([id, c]) => (characterId && id === characterId) || (!characterId && charName && c.name === charName)
  );
  const targetChar = charEntry ? charEntry[1] : null;
  if (!targetChar) return false;
  if (rollId) {
    resetInitiativeRollIds.add(rollId);
    if (resetInitiativeRollIds.size > 100) {
      const oldest = resetInitiativeRollIds.values().next().value;
      if (oldest) resetInitiativeRollIds.delete(oldest);
    }
  }
  targetChar.data ??= {};
  targetChar.data.stats ??= {};
  const hadActionTotalRoll = Boolean(targetChar.data.actionTotalRoll);
  if (hadActionTotalRoll) {
    delete targetChar.data.actionTotalRoll;
  }
  const actionTotalInfo = computeActionTotalInfo(getCharacterStatSum(targetChar));
  const baseActionsStr = String(actionTotalInfo.baseActions);
  const weaponInfo = getSelectedWeaponDamageInfo(targetChar);
  const initialFreeBlockStr = weaponInfo?.freeBlock ? '1' : '0';
  const initialComboStr = '0';
  const fullChanged = String(targetChar.data.stats.FullRestante ?? '') !== baseActionsStr;
  const freeChanged = String(targetChar.data.stats.FreeRestante ?? '') !== baseActionsStr;
  const freeBlockChanged = String(targetChar.data.stats.FreeBlock ?? '') !== initialFreeBlockStr;
  const comboChanged = String(targetChar.data.stats.Combo ?? '') !== initialComboStr;
  const comboFlagChanged = Boolean(targetChar.data.comboGrantedThisRound);
  const tempCounterFlagChanged = Boolean(targetChar.data.tempCounterStrikeFreeAction);
  targetChar.data.stats.FullRestante = baseActionsStr;
  targetChar.data.stats.FreeRestante = baseActionsStr;
  targetChar.data.stats.FreeBlock = initialFreeBlockStr;
  targetChar.data.stats.Combo = initialComboStr;
  targetChar.data.comboGrantedThisRound = false;
  targetChar.data.tempCounterStrikeFreeAction = false;
  if (hadActionTotalRoll || fullChanged || freeChanged || freeBlockChanged || comboChanged || comboFlagChanged || tempCounterFlagChanged) {
    targetChar.updatedAt = Date.now();
    state.updatedAt = Date.now();
    queueSave(300);
    return true;
  }
  return false;
}

function recordInitiative(characterId, charName, playerName, isAssigned, label, bonus, d12, total, rollId = null) {
  state.initiativeTracker ??= {};
  const charEntry = Object.entries(state.characters).find(([id, c]) => id === characterId || c.name === charName);
  const effectiveId = characterId || (charEntry ? charEntry[0] : (charName || 'unknown'));
  const effectiveAssigned = charEntry ? Boolean(charEntry[1].ownerId) : Boolean(isAssigned);
  const inCombat = charEntry ? (charEntry[1].data?.inCombat !== false) : true;

  resetActionTotalRollForCharacter(effectiveId, charName, rollId);

  state.initiativeTracker[effectiveId] = {
    characterId: effectiveId,
    charName: charName || 'Character',
    playerName: playerName || (effectiveAssigned ? 'Assigned' : 'Unassigned (NPC)'),
    isAssigned: effectiveAssigned,
    inCombat,
    label: label || 'Initiative',
    bonus: parseInt(bonus) || 0,
    d12: parseInt(d12) || 0,
    total: parseInt(total) || 0,
    timestamp: Date.now()
  };
  queueSave(300);
}

function displayAndAnnounceInitiativeResult(label, bonus, d12Val, total, charName, playerName, broadcast = true, characterId = null, rollId = null) {
  const currentRollId = rollId || `roll_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
  const bonusNum = parseInt(bonus) || 0;
  const d12Num = parseInt(d12Val) || 0;
  const totalNum = parseInt(total) || (d12Num + bonusNum);
  const bonusStr = bonusNum > 0 ? `+ ${bonusNum}` : (bonusNum < 0 ? `- ${Math.abs(bonusNum)}` : '');

  activeRollResult = {
    rollId: currentRollId,
    type: 'initiative',
    label,
    bonus: bonusNum,
    d12: d12Num,
    total: totalNum,
    colorTone: 'green',
    charName: charName || 'Character',
    characterId,
    playerName: playerName || 'Player',
    playerId: user.id,
    timestamp: Date.now()
  };

  addRollToHistory({
    id: currentRollId,
    timestamp: Date.now(),
    type: 'initiative',
    charName: charName || 'Character',
    playerName: playerName || 'Player',
    statName: `Initiative (${label})`,
    detail: `1D12 (${d12Num}) ${bonusNum >= 0 ? `+ ${bonusNum}` : `- ${Math.abs(bonusNum)}`} = ${totalNum}`,
    roll: totalNum,
    outcomeType: 'initiative',
    outcomeLabel: `Initiative: ${totalNum}`,
    colorTone: 'green'
  });

  recordInitiative(characterId, charName, playerName, null, label, bonusNum, d12Num, totalNum, currentRollId);

  if (broadcast && OBR.isAvailable && OBR.broadcast) {
    try {
      OBR.broadcast.sendMessage('terranova/stat-roll-result', activeRollResult, { destination: 'ALL' });
    } catch (e) {}
  }

  if (OBR.isAvailable && OBR.notification?.show) {
    OBR.notification.show(
      `⚔️ ${activeRollResult.charName} (${playerName || 'Player'}) rolled Initiative (${label}): 1D12 (${d12Num}) ${bonusStr} = ${totalNum}`,
      'DEFAULT'
    );
  }

  render();
}

function computeActionTotalInfo(statSum) {
  const safeSum = Number.isFinite(statSum) ? statSum : 0;
  const rawTenths = Math.floor((safeSum / 90) * 10);
  const baseActions = Math.floor(rawTenths / 10);
  const tenths = ((rawTenths % 10) + 10) % 10;
  const formatted = (rawTenths / 10).toFixed(1);
  const canRollRounding = tenths >= 5 && tenths <= 9;
  return {
    rawTenths,
    baseActions,
    tenths,
    formatted,
    canRollRounding,
    roundDown: baseActions,
    roundUp: baseActions + 1
  };
}

function resolveActionTotalRounding(actionTotalInfo, outcomeType, targetTier = 'standard') {
  const isNaturalYellowOrHigher = outcomeType === 'yellow' || outcomeType === 'red' || outcomeType === 'crit-success';
  const isRoundUp = targetTier === 'yellow' || isNaturalYellowOrHigher;
  return {
    isRoundUp,
    direction: isRoundUp ? 'Round Up' : 'Round Down',
    resolvedActions: isRoundUp ? actionTotalInfo.roundUp : actionTotalInfo.roundDown,
    usedKarmaTarget: targetTier === 'yellow'
  };
}

function getResolvedActionTotalRoll(character, actionTotalInfo) {
  const saved = character?.data?.actionTotalRoll;
  if (!saved || !actionTotalInfo?.canRollRounding) return null;
  if (saved.rawTenths !== actionTotalInfo.rawTenths) return null;
  const resolvedActions = Number(saved.resolvedActions);
  if (!Number.isFinite(resolvedActions)) return null;
  return {
    rawTenths: saved.rawTenths,
    resolvedActions,
    direction: saved.direction || (resolvedActions >= actionTotalInfo.roundUp ? 'Round Up' : 'Round Down'),
    outcomeType: saved.outcomeType || null,
    targetTier: saved.targetTier || 'standard',
    karmaCost: Number(saved.karmaCost) || 0
  };
}

function displayAndAnnounceRollResult(statName, statValue, rolledTotal, charName, playerName, broadcast = true, rollId = null, targetTier = 'standard', columnShift = 0, vsIntensity = null, rollMode = null, originalRoll = null, actionTotalRoll = null, characterId = null, actionMeta = null) {
  const cShift = parseInt(columnShift) || 0;
  const intensity = Number.isInteger(vsIntensity) ? vsIntensity : null;
  const rollAdjustment = intensity === null ? 0 : (parseFloat(statValue) || 0) - intensity;
  const adjustedRoll = rolledTotal + rollAdjustment;
  const resolution = resolveUniversalRoll(statValue, adjustedRoll, cShift);
  const currentRollId = rollId || `roll_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;

  let karmaCost = 0;
  if (targetTier === 'green') {
    if (resolution.outcomeType === 'fail' || resolution.outcomeType === 'crit-fail') karmaCost = 1;
  } else if (targetTier === 'yellow') {
    if (resolution.outcomeType === 'fail' || resolution.outcomeType === 'crit-fail') karmaCost = 2;
    else if (resolution.outcomeType === 'green') karmaCost = 1;
  } else if (targetTier === 'red') {
    if (resolution.outcomeType === 'fail' || resolution.outcomeType === 'crit-fail') karmaCost = 3;
    else if (resolution.outcomeType === 'green') karmaCost = 2;
    else if (resolution.outcomeType === 'yellow') karmaCost = 1;
  }

  let finalOutcomeLabel = resolution.outcomeLabel;
  if (targetTier && targetTier !== 'standard') {
    if (karmaCost > 0) {
      finalOutcomeLabel = `${resolution.outcomeLabel} (Karma: ${karmaCost})`;
    } else {
      finalOutcomeLabel = `${resolution.outcomeLabel} (${targetTier.toUpperCase()} Met)`;
    }
  }

  let actionTotalRounding = null;
  if (actionTotalRoll) {
    actionTotalRounding = resolveActionTotalRounding(actionTotalRoll, resolution.outcomeType, targetTier);
    finalOutcomeLabel = `${finalOutcomeLabel} ➔ ${actionTotalRounding.direction} (${actionTotalRounding.resolvedActions})`;

    const targetChar = (characterId && state.characters[characterId]) || (broadcast ? currentCharacter() : null);
    if (targetChar && (broadcast || !OBR.isAvailable)) {
      targetChar.data ??= {};
      targetChar.data.stats ??= {};
      const previousEffective = targetChar.data.actionTotalRoll && targetChar.data.actionTotalRoll.rawTenths === actionTotalRoll.rawTenths
        ? Number(targetChar.data.actionTotalRoll.resolvedActions)
        : actionTotalRoll.roundDown;
      const actionDelta = actionTotalRounding.resolvedActions - (Number.isFinite(previousEffective) ? previousEffective : actionTotalRoll.roundDown);
      if (actionDelta !== 0) {
        const curFull = parseInt(targetChar.data.stats.FullRestante, 10);
        const curFree = parseInt(targetChar.data.stats.FreeRestante, 10);
        targetChar.data.stats.FullRestante = String(Math.max(0, (Number.isFinite(curFull) ? curFull : 0) + actionDelta));
        targetChar.data.stats.FreeRestante = String(Math.max(0, (Number.isFinite(curFree) ? curFree : 0) + actionDelta));
      }
      targetChar.data.actionTotalRoll = {
        rawTenths: actionTotalRoll.rawTenths,
        resolvedActions: actionTotalRounding.resolvedActions,
        direction: actionTotalRounding.direction,
        outcomeType: resolution.outcomeType,
        targetTier,
        karmaCost
      };
      targetChar.updatedAt = Date.now();
      state.updatedAt = Date.now();
      queueSave(300);
    }
  }

  let crit100ActionBonus = null;
  if (actionMeta && rolledTotal === 100) {
    const targetChar = (characterId && state.characters[characterId]) || (broadcast ? currentCharacter() : null);
    if (targetChar && (broadcast || !OBR.isAvailable)) {
      crit100ActionBonus = applyCritical100ActionEffects(targetChar, actionMeta);
      if (crit100ActionBonus?.summary) {
        finalOutcomeLabel = `${finalOutcomeLabel} ➔ ${crit100ActionBonus.summary}`;
      }
    }
  }

  activeRollResult = {
    rollId: currentRollId,
    statName,
    statValue: resolution.statValue,
    roll: resolution.roll,
    rawRoll: rolledTotal,
    rollAdjustment,
    vsIntensity: intensity,
    rollMode,
    originalRoll,
    rankCode: resolution.rankCode,
    rankName: resolution.rankName,
    colIndex: resolution.colIndex,
    rowIndex: resolution.rowIndex,
    colorTone: resolution.colorTone,
    outcomeType: resolution.outcomeType,
    outcomeLabel: finalOutcomeLabel,
    actionTotalRounding,
    targetTier,
    karmaCost,
    columnShift: cShift,
    charName: charName || 'Character',
    playerName: playerName || 'Player',
    playerId: user.id,
    timestamp: Date.now()
  };

  playNaturalRollCritSound(rolledTotal, currentRollId);

  const targetSuffix = targetTier && targetTier !== 'standard' ? ` [Target: ${targetTier.toUpperCase()}, Karma: ${karmaCost}]` : '';
  const shiftSuffix = cShift !== 0 ? ` [CS: ${cShift > 0 ? '+' + cShift : cShift}]` : '';
  addRollToHistory({
    id: currentRollId,
    timestamp: Date.now(),
    type: 'stat',
    charName: charName || 'Character',
    playerName: playerName || 'Player',
    statName: targetTier && targetTier !== 'standard' ? `${statName} (${targetTier.toUpperCase()})` : statName,
    statValue: resolution.statValue,
    rankName: resolution.rankName,
    detail: `D100 = ${resolution.roll}${intensity === null ? '' : ` (raw ${rolledTotal} ${rollAdjustment >= 0 ? '+' : '-'} ${Math.abs(rollAdjustment)}; Vs Intensity ${intensity})`} (${resolution.statValue} ➔ ${resolution.rankName})${shiftSuffix}${targetSuffix}`,
    roll: resolution.roll,
    outcomeType: resolution.outcomeType,
    outcomeLabel: finalOutcomeLabel,
    colorTone: resolution.colorTone
  });

  if (broadcast && OBR.isAvailable && OBR.broadcast) {
    try {
      OBR.broadcast.sendMessage('terranova/stat-roll-result', activeRollResult, { destination: 'ALL' });
    } catch (e) {}
  }

  if (OBR.isAvailable && OBR.notification?.show) {
    const isSuccess = resolution.outcomeType === 'green' || resolution.outcomeType === 'yellow' || resolution.outcomeType === 'red' || resolution.outcomeType === 'crit-success';
    const karmaNote = targetTier && targetTier !== 'standard' ? ` [Target: ${targetTier.toUpperCase()}${karmaCost > 0 ? `, Karma: ${karmaCost}` : ''}]` : '';
    const csNote = cShift !== 0 ? ` [CS: ${cShift > 0 ? '+' + cShift : cShift}]` : '';
    const outcomeNotificationText = actionTotalRounding
      ? `${resolution.outcomeLabel.toUpperCase()} ➔ ${actionTotalRounding.direction.toUpperCase()} (${actionTotalRounding.resolvedActions})`
      : crit100ActionBonus?.summary
        ? `${resolution.outcomeLabel.toUpperCase()} ➔ ${crit100ActionBonus.summary.toUpperCase()}`
        : resolution.outcomeLabel.toUpperCase();
    OBR.notification.show(
      `🎲 ${activeRollResult.charName} (${playerName || 'Player'}) rolled ${statName}${csNote} [${activeRollResult.statValue} ➔ ${resolution.rankName}]: D100 = ${resolution.roll} ➔ ${outcomeNotificationText}${karmaNote}`,
      isSuccess ? 'DEFAULT' : 'WARNING'
    );
  }

  render();
}

function displayAndAnnounceDamageResult(weaponName, modLabel, diceStrOrCount, sides, individualRolls, flatBonus, totalDamage, charName, playerName, broadcast = true, rollId = null, multiplier = 1, formulaRollGroups = null) {
  const currentRollId = rollId || `roll_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
  const label = `${weaponName}${modLabel ? ' (' + modLabel + ')' : ''}`;
  
  let diceStr = '1D10';
  if (typeof diceStrOrCount === 'string' && diceStrOrCount) {
    diceStr = diceStrOrCount;
  } else if (typeof diceStrOrCount === 'number' && sides) {
    diceStr = `${diceStrOrCount}D${sides}`;
  } else if (diceStrOrCount) {
    diceStr = String(diceStrOrCount);
  }

  const bonus = parseInt(flatBonus) || 0;
  const bonusStr = bonus > 0 ? `+ ${bonus}` : (bonus < 0 ? `- ${Math.abs(bonus)}` : '');

  activeRollResult = {
    rollId: currentRollId,
    type: 'damage',
    label,
    weaponName,
    modLabel,
    diceStr,
    flatBonus: bonus,
    multiplier,
    individualRolls: individualRolls || [],
    formulaRollGroups,
    total: totalDamage,
    colorTone: 'red',
    outcomeType: 'red',
    outcomeLabel: `Damage: ${totalDamage}`,
    charName: charName || 'Character',
    playerName: playerName || 'Player',
    playerId: user.id,
    timestamp: Date.now()
  };

  const rollsText = (individualRolls && individualRolls.length > 0) ? individualRolls.join(', ') : (totalDamage - bonus);
  const damageParts = formulaRollGroups?.length
    ? [formatFormulaRollGroups(formulaRollGroups)]
    : [`${diceStr} (${rollsText})`];
  if (bonusStr) damageParts.push(bonusStr);
  const damageExpression = damageParts.join(' ');
  const totalExpression = multiplier !== 1
    ? `(${damageExpression}) x ${multiplier} = ${totalDamage}`
    : `${damageExpression} = ${totalDamage}`;

  addRollToHistory({
    id: currentRollId,
    timestamp: Date.now(),
    type: 'damage',
    charName: charName || 'Character',
    playerName: playerName || 'Player',
    statName: `Damage - ${label}`,
    detail: totalExpression,
    roll: totalDamage,
    outcomeType: 'red',
    outcomeLabel: `Damage: ${totalDamage}`,
    colorTone: 'red'
  });

  if (broadcast && OBR.isAvailable && OBR.broadcast) {
    try {
      OBR.broadcast.sendMessage('terranova/stat-roll-result', activeRollResult, { destination: 'ALL' });
    } catch (e) {}
  }

  if (OBR.isAvailable && OBR.notification?.show) {
    OBR.notification.show(
      `💥 ${charName || 'Character'} (${playerName || 'Player'}) rolled Damage (${label}): ${totalExpression}`,
      'DEFAULT'
    );
  }

  render();
}

async function rollUniversalCheck(name, statValue, targetTier = 'standard', columnShift = 0, vsIntensity = null, actionMeta = null) {
  const character = currentCharacter();
  const charId = activeCharacterId || Object.entries(state.characters).find(([_, c]) => c === character)?.[0] || null;
  const numVal = parseFloat(statValue) || 0;
  const cShift = parseInt(columnShift) || 0;
  const intensity = vsIntensity === '' || vsIntensity === null || vsIntensity === undefined
    ? null
    : Number(vsIntensity);
  const validIntensity = Number.isInteger(intensity) ? intensity : null;
  const charName = character?.name || 'Character';

  const rollId = `roll_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
  const timestamp = Date.now();
  let playerId = user?.id || 'local-player';
  let playerName = user?.name || 'Player';

  if (OBR.isAvailable) {
    try {
      playerId = await OBR.player.getId();
      playerName = await OBR.player.getName();
    } catch (e) {}
  }

  const rollInfo = {
    rollId,
    type: 'stat',
    statName: name,
    statValue: numVal,
    targetTier,
    columnShift: cShift,
    vsIntensity: validIntensity,
    actionMeta,
    charName,
    characterId: charId,
    playerName,
    playerId,
    timestamp
  };

  pendingStatRolls.set(rollId, rollInfo);

  const payload = {
    rollId,
    playerId,
    playerName,
    rollTarget: 'everyone',
    diceNotation: '1d100',
    diceCounts: { d1: 0, d2: 0, d3: 0, d4: 0, d6: 0, d8: 0, d10: 0, d12: 0, d20: 0, d100: 1, dF: 0 },
    diceIndices: { d1: 0, d2: 0, d3: 0, d4: 0, d6: 0, d8: 0, d10: 0, d12: 0, d20: 0, d100: 0, dF: 0 },
    showResults: true,
    timestamp,
    source: 'dice-plus'
  };

  if (OBR.isAvailable && OBR.broadcast) {
    try {
      await OBR.broadcast.sendMessage('terranova/stat-roll-start', rollInfo, { destination: 'ALL' });
    } catch (e) {}

    try {
      await OBR.broadcast.sendMessage('dice-plus/roll-request', payload, { destination: 'LOCAL' });
      if (OBR.notification?.show) {
        const preview = resolveUniversalRoll(numVal, 50, cShift);
        const shiftNote = cShift !== 0 ? ` (CS ${cShift > 0 ? '+' + cShift : cShift})` : '';
        OBR.notification.show(`Rolling 1D100 for ${name}${shiftNote} (${numVal} ➔ ${preview.rankName})...`);
      }
    } catch (err) {
      try {
        await OBR.broadcast.sendMessage('dice-plus/roll-request', payload, { destination: 'ALL' });
      } catch (e) {}
    }
  } else {
    const roll = Math.floor(Math.random() * 100) + 1;
    displayAndAnnounceRollResult(name, numVal, roll, charName, playerName, false, rollId, targetTier, cShift, validIntensity, null, null, null, charId, actionMeta);
  }
}

async function rollWeaponDamage(weaponName, diceString, baseBonus, modLabel = '', modBonus = 0, multiplier = 1, formulaDiceGroups = null) {
  const character = currentCharacter();
  if (expireTempCounterStrikeFreeAction(character)) {
    render();
  }
  const charId = activeCharacterId || Object.entries(state.characters).find(([_, c]) => c === character)?.[0] || null;
  const charName = character?.name || 'Character';

  const parsed = parseDiceAndModifiers(diceString || '1D10');
  let diceGroups = [];
  let diceStringRepr = '1D10';
  let embeddedFlat = 0;
  let totalDiceCount = 1;
  let primarySides = 10;
  let diceCounts = { d1: 0, d2: 0, d3: 0, d4: 0, d6: 0, d8: 0, d10: 0, d12: 0, d20: 0, d100: 0, dF: 0 };

  if (formulaDiceGroups) {
    diceGroups = formulaDiceGroups.map((group) => ({
      ...group,
      multiplierSteps: Array.isArray(group.multiplierSteps) ? group.multiplierSteps : []
    }));
    diceStringRepr = diceGroups.map((group, index) => {
      const sign = group.sign < 0 ? '-' : '+';
      const prefix = index === 0 ? (sign === '-' ? '-' : '') : ` ${sign} `;
      const operations = group.multiplierSteps.map((step) => ` ${step.operator} ${step.value}`).join('');
      return `${prefix}${group.count}D${group.sides}${operations}`;
    }).join('');
    totalDiceCount = diceGroups.reduce((total, group) => total + group.count, 0);
    primarySides = diceGroups[0]?.sides || 10;
    for (const group of diceGroups) {
      const countsKey = `d${group.sides}`;
      if (diceCounts[countsKey] !== undefined) diceCounts[countsKey] += group.count;
    }
  } else if (parsed && parsed.hasDice) {
    diceGroups = parsed.diceGroups;
    diceStringRepr = parsed.diceString;
    embeddedFlat = parsed.flatBonus || 0;
    totalDiceCount = parsed.totalDiceCount || 1;
    primarySides = parsed.sides || 10;
    diceCounts = parsed.diceCounts;
  } else {
    const match = (diceString || '1D10').match(/^(\d*)\s*[dD]\s*(\d+)/);
    const count = match ? (parseInt(match[1]) || 1) : 1;
    const sides = match ? parseInt(match[2]) : 10;
    diceGroups = [{ count, sides, sign: 1 }];
    diceStringRepr = `${count}D${sides}`;
    totalDiceCount = count;
    primarySides = sides;
    const countsKey = `d${sides}`;
    if (diceCounts[countsKey] !== undefined) {
      diceCounts[countsKey] = count;
    }
  }

  const bBonus = parseInt(baseBonus) || 0;
  const mBonus = parseInt(modBonus) || 0;
  const totalFlat = embeddedFlat + bBonus + mBonus;

  const rollId = `roll_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
  const timestamp = Date.now();
  let playerId = user?.id || 'local-player';
  let playerName = user?.name || 'Player';

  if (OBR.isAvailable) {
    try {
      playerId = await OBR.player.getId();
      playerName = await OBR.player.getName();
    } catch (e) {}
  }

  const notation = formatDiceNotation(diceGroups, totalFlat, true);
  const dicePlusNotation = formatDiceNotation(diceGroups, totalFlat, !formulaDiceGroups);

  const rollInfo = {
    rollId,
    type: 'damage',
    label: `${weaponName}${modLabel ? ' (' + modLabel + ')' : ''}`,
    weaponName,
    modLabel,
    diceStr: diceStringRepr,
    diceGroups,
    formulaDiceGroups: formulaDiceGroups ? diceGroups : null,
    count: totalDiceCount,
    sides: primarySides,
    flatBonus: totalFlat,
    multiplier,
    notation,
    charName,
    characterId: charId,
    playerName,
    playerId,
    timestamp
  };

  pendingStatRolls.set(rollId, rollInfo);

  const diceIndices = { d1: 0, d2: 0, d3: 0, d4: 0, d6: 0, d8: 0, d10: 0, d12: 0, d20: 0, d100: 0, dF: 0 };

  const payload = {
    rollId,
    playerId,
    playerName,
    rollTarget: 'everyone',
    diceNotation: dicePlusNotation,
    diceCounts,
    diceIndices,
    showResults: true,
    timestamp,
    source: 'dice-plus'
  };

  if (OBR.isAvailable && OBR.broadcast) {
    try {
      await OBR.broadcast.sendMessage('terranova/stat-roll-start', rollInfo, { destination: 'ALL' });
    } catch (e) {}

    try {
      await OBR.broadcast.sendMessage('dice-plus/roll-request', payload, { destination: 'LOCAL' });
      if (OBR.notification?.show) {
        OBR.notification.show(`Rolling Damage for ${weaponName}${modLabel ? ' (' + modLabel + ')' : ''}: ${notation}...`);
      }
    } catch (err) {
      try {
        await OBR.broadcast.sendMessage('dice-plus/roll-request', payload, { destination: 'ALL' });
      } catch (e) {}
    }
  } else {
    let diceTotal = 0;
    const individualRolls = [];
    const formulaRollGroupsForDisplay = formulaDiceGroups ? [] : null;
    for (const g of diceGroups) {
      let groupTotal = 0;
      const groupRolls = [];
      for (let i = 0; i < g.count; i++) {
        const die = Math.floor(Math.random() * g.sides) + 1;
        individualRolls.push(die);
        groupRolls.push(die);
        groupTotal += die;
      }
      if (formulaDiceGroups) {
        for (const step of g.multiplierSteps) {
          groupTotal = step.operator === '*'
            ? Math.floor(groupTotal * step.value)
            : Math.floor(groupTotal / step.value);
        }
      }
      diceTotal += groupTotal * g.sign;
      if (formulaRollGroupsForDisplay) {
        formulaRollGroupsForDisplay.push({ ...g, rolls: groupRolls });
      }
    }
    const totalDamage = Math.floor(diceTotal * multiplier + totalFlat * multiplier);
    displayAndAnnounceDamageResult(weaponName, modLabel, diceStringRepr, null, individualRolls, totalFlat, totalDamage, charName, playerName, false, rollId, multiplier, formulaRollGroupsForDisplay);
  }
}

function parseDiceAndModifiers(str) {
  if (!str || typeof str !== 'string') return null;
  const trimmed = str.trim();
  if (!trimmed || trimmed === '—') return null;

  let mathPortion = trimmed;
  let textSuffix = '';
  const matchSuffix = trimmed.match(/^([+\-\d\s\*\/\%\(\)dD\.]+?)(\s+(?![dD]\d+\b)[A-Za-z].*)$/);
  if (matchSuffix) {
    mathPortion = matchSuffix[1].trim();
    textSuffix = matchSuffix[2].trim();
  }

  const tokens = [];
  let remaining = mathPortion;
  while (remaining) {
    const leadingSpace = remaining.match(/^\s+/);
    if (leadingSpace) remaining = remaining.slice(leadingSpace[0].length);
    if (!remaining) break;

    const diceMatch = remaining.match(/^(\d*)\s*[dD]\s*(\d+)/);
    if (diceMatch) {
      tokens.push({ type: 'dice', count: parseInt(diceMatch[1], 10) || 1, sides: parseInt(diceMatch[2], 10) });
      remaining = remaining.slice(diceMatch[0].length);
      continue;
    }
    const numberMatch = remaining.match(/^(?:\d+(?:\.\d*)?|\.\d+)/);
    if (numberMatch) {
      tokens.push({ type: 'number', value: Number(numberMatch[0]) });
      remaining = remaining.slice(numberMatch[0].length);
      continue;
    }
    const operator = remaining[0];
    if ('()+-*/%'.includes(operator)) {
      tokens.push({ type: operator });
      remaining = remaining.slice(1);
      continue;
    }
    return { hasDice: false, isNumeric: false, text: trimmed };
  }

  let tokenIndex = 0;
  const numberValue = (value) => ({ flat: value, diceGroups: [] });
  const combine = (left, right, sign) => ({
    flat: left.flat + sign * right.flat,
    diceGroups: left.diceGroups.concat(right.diceGroups.map((group) => ({
      ...group,
      sign: group.sign * sign
    })))
  });
  const scale = (value, factor, operator = null, divisor = null) => ({
    flat: operator === '*'
      ? Math.floor(value.flat * factor)
      : operator === '/'
        ? Math.floor(value.flat / divisor)
        : value.flat * factor,
    diceGroups: value.diceGroups.map((group) => ({
      ...group,
      coefficient: group.coefficient * Math.abs(factor),
      sign: group.sign * Math.sign(factor),
      multiplierSteps: operator
        ? [...group.multiplierSteps, { operator, value: operator === '/' ? divisor : factor }]
        : group.multiplierSteps
    }))
  });

  function parsePrimary() {
    const token = tokens[tokenIndex];
    if (!token) throw new Error('Missing formula value');
    if (token.type === '+' || token.type === '-') {
      tokenIndex++;
      const value = parsePrimary();
      return token.type === '-' ? scale(value, -1) : value;
    }
    if (token.type === '(') {
      tokenIndex++;
      const value = parseExpression();
      if (tokens[tokenIndex]?.type !== ')') throw new Error('Missing closing parenthesis');
      tokenIndex++;
      return value;
    }
    if (token.type === 'number') {
      tokenIndex++;
      return numberValue(token.value);
    }
    if (token.type === 'dice') {
      tokenIndex++;
      return {
        flat: 0,
        diceGroups: [{ count: token.count, sides: token.sides, sign: 1, coefficient: 1, multiplierSteps: [] }]
      };
    }
    throw new Error('Invalid formula value');
  }

  function parseTerm() {
    let value = parsePrimary();
    while (['*', '/', '%'].includes(tokens[tokenIndex]?.type)) {
      const operator = tokens[tokenIndex++].type;
      const right = parsePrimary();
      const leftHasDice = value.diceGroups.length > 0;
      const rightHasDice = right.diceGroups.length > 0;
      if (operator === '*') {
        if (leftHasDice && rightHasDice) throw new Error('Cannot multiply dice expressions');
        if (leftHasDice) value = scale(value, right.flat, '*');
        else if (rightHasDice) value = scale(right, value.flat, '*');
        else value = numberValue(Math.floor(value.flat * right.flat));
      } else {
        if (rightHasDice || right.flat === 0 || (operator === '%' && leftHasDice)) {
          throw new Error('Invalid dice division or modulo');
        }
        value = operator === '/'
          ? scale(value, 1 / right.flat, '/', right.flat)
          : numberValue(value.flat % right.flat);
      }
    }
    return value;
  }

  function parseExpression() {
    let value = parseTerm();
    while (tokens[tokenIndex]?.type === '+' || tokens[tokenIndex]?.type === '-') {
      const operator = tokens[tokenIndex++].type;
      value = combine(value, parseTerm(), operator === '+' ? 1 : -1);
    }
    return value;
  }

  let parsed;
  try {
    parsed = parseExpression();
    if (tokenIndex !== tokens.length) throw new Error('Unexpected formula token');
  } catch {
    return { hasDice: false, isNumeric: false, text: trimmed };
  }

  if (!parsed.diceGroups.length) {
    return {
      hasDice: false,
      isNumeric: true,
      total: Math.floor(parsed.flat),
      suffix: textSuffix
    };
  }

  const diceGroups = parsed.diceGroups.filter((group) => group.coefficient !== 0);
  const totalDiceCount = diceGroups.reduce((total, group) => total + group.count, 0);
  const diceCounts = { d1: 0, d2: 0, d3: 0, d4: 0, d6: 0, d8: 0, d10: 0, d12: 0, d20: 0, d100: 0, dF: 0 };
  const diceParts = diceGroups.map((group, index) => {
    const sign = group.sign < 0 ? '-' : '+';
    const prefix = index === 0 ? (sign === '-' ? '-' : '') : ` ${sign} `;
    const multiplier = group.coefficient === 1 ? '' : ` * ${group.coefficient}`;
    const key = `d${group.sides}`;
    if (diceCounts[key] !== undefined) diceCounts[key] += group.count;
    return `${prefix}${group.count}D${group.sides}${multiplier}`;
  });
  const diceString = diceParts.join('');
  const flatBonus = Math.floor(parsed.flat);
  const diceNotation = `${diceString}${flatBonus > 0 ? ` + ${flatBonus}` : flatBonus < 0 ? ` - ${Math.abs(flatBonus)}` : ''}`;

  return {
    hasDice: true,
    isNumeric: false,
    diceGroups,
    totalDiceCount,
    diceString,
    diceNotation,
    diceCounts,
    count: diceGroups[0]?.count || 1,
    sides: diceGroups[0]?.sides || 10,
    flatBonus,
    multiplier: 1,
    suffix: textSuffix
  };
}

function formatDiceNotation(diceGroups, flatBonus, includeMultipliers = true) {
  let notation = diceGroups.map((group, index) => {
    const prefix = index > 0 ? (group.sign < 0 ? '- ' : '+ ') : (group.sign < 0 ? '-' : '');
    const operations = includeMultipliers
      ? (group.multiplierSteps || []).map((step) => ` ${step.operator} ${step.value}`).join('')
      : '';
    return `${prefix}${group.count}d${group.sides}${operations}`;
  }).join(' ');

  if (flatBonus > 0) notation += ` + ${flatBonus}`;
  else if (flatBonus < 0) notation += ` - ${Math.abs(flatBonus)}`;
  return notation;
}

function formatFormulaRollGroups(groups) {
  return groups.map((group, index) => {
    const sign = group.sign < 0 ? '-' : '+';
    const prefix = index === 0 ? (sign === '-' ? '-' : '') : ` ${sign} `;
    const rollText = group.rolls.length ? ` (${group.rolls.join(', ')})` : '';
    const multiplierText = group.multiplierSteps.map((step) => ` ${step.operator} ${step.value}`).join('');
    return `${prefix}${group.count}D${group.sides}${rollText}${multiplierText}`;
  }).join('');
}

async function rollFormulaEffect(actionName, tierLabel, expression) {
  const character = currentCharacter();
  if (expireTempCounterStrikeFreeAction(character)) {
    render();
  }
  const charId = activeCharacterId || Object.entries(state.characters).find(([_, c]) => c === character)?.[0] || null;
  const charName = character?.name || 'Character';

  const parsed = parseDiceAndModifiers(expression);
  const label = `${actionName} (${tierLabel})`;

  if (parsed && parsed.hasDice && parsed.totalDiceCount > 0) {
    const modLabel = `${tierLabel}${parsed.suffix ? ' - ' + parsed.suffix : ''}`;
    await rollWeaponDamage(actionName, parsed.diceString, parsed.flatBonus, modLabel, 0, 1, parsed.diceGroups);
    return;
  }

  const rollId = `roll_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
  const timestamp = Date.now();
  let playerId = user?.id || 'local-player';
  let playerName = user?.name || 'Player';

  if (OBR.isAvailable) {
    try {
      playerId = await OBR.player.getId();
      playerName = await OBR.player.getName();
    } catch (e) {}
  }

  let detailStr = expression;
  let outcomeText = expression;
  let isNumeric = false;
  let totalVal = null;

  if (parsed && parsed.hasDice && parsed.count === 0) {
    totalVal = parsed.flatBonus;
    detailStr = `${parsed.flatBonus}${parsed.suffix ? ' ' + parsed.suffix : ''}`;
    outcomeText = `Result: ${parsed.flatBonus}${parsed.suffix ? ' ' + parsed.suffix : ''}`;
    isNumeric = true;
  } else if (parsed && parsed.isNumeric) {
    totalVal = parsed.total;
    detailStr = `Result: ${parsed.total}`;
    outcomeText = `Result: ${parsed.total}`;
    isNumeric = true;
  }

  const colorTone = tierLabel.toLowerCase().includes('crit') ? 'crit' : (tierLabel.toLowerCase().includes('red') ? 'red' : (tierLabel.toLowerCase().includes('yellow') ? 'yellow' : 'green'));

  activeRollResult = {
    rollId,
    type: isNumeric ? 'damage' : 'effect',
    label,
    weaponName: actionName,
    modLabel: tierLabel,
    diceStr: isNumeric ? detailStr : 'Effect',
    flatBonus: totalVal ?? 0,
    individualRolls: [],
    total: totalVal ?? detailStr,
    colorTone,
    outcomeType: colorTone,
    outcomeLabel: outcomeText,
    charName: charName || 'Character',
    playerName: playerName || 'Player',
    playerId,
    timestamp
  };

  addRollToHistory({
    id: rollId,
    timestamp,
    type: isNumeric ? 'damage' : 'effect',
    charName: charName || 'Character',
    playerName: playerName || 'Player',
    statName: `${actionName} - ${tierLabel}`,
    detail: detailStr,
    roll: totalVal ?? detailStr,
    outcomeType: activeRollResult.outcomeType,
    outcomeLabel: outcomeText,
    colorTone: activeRollResult.colorTone
  });

  if (OBR.isAvailable && OBR.broadcast) {
    try {
      OBR.broadcast.sendMessage('terranova/stat-roll-result', activeRollResult, { destination: 'ALL' });
    } catch (e) {}
  }

  if (OBR.isAvailable && OBR.notification?.show) {
    OBR.notification.show(`✨ ${charName} (${playerName}) - ${actionName} [${tierLabel}]: ${outcomeText}`, 'DEFAULT');
  }

  render();
}

function universalChartTableHtml() {
  const h0 = chartRankCodes;
  const h1 = chartRankNames;
  const h2 = chartRankValues;
  const h3 = chartStatRanges;

  const colgroupHtml = `
    <colgroup>
      <col class="col-roll" />
      ${h0.map((code, idx) => code === '|' ? '<col class="col-divider" />' : `<col class="col-rank ${activeRollResult?.colIndex === idx ? 'col-highlighted' : ''}" />`).join('')}
    </colgroup>
  `;

  const headerHtml = `
    <thead>
      <tr class="chart-hdr-row rank-codes">
        <th class="chart-col-roll" rowspan="4">Roll</th>
        ${h0.map((code, idx) => code === '|' ? '<th class="chart-col-divider" rowspan="4"></th>' : `<th class="chart-col-rank ${activeRollResult?.colIndex === idx ? 'hdr-highlighted' : ''}">${esc(code)}</th>`).join('')}
      </tr>
      <tr class="chart-hdr-row rank-names">
        ${h1.map((name, idx) => h0[idx] === '|' ? '' : `<th class="chart-col-name ${activeRollResult?.colIndex === idx ? 'hdr-highlighted' : ''}">${esc(name)}</th>`).join('')}
      </tr>
      <tr class="chart-hdr-row rank-values">
        ${h2.map((val, idx) => h0[idx] === '|' ? '' : `<th class="chart-col-val ${activeRollResult?.colIndex === idx ? 'hdr-highlighted' : ''}">${esc(val)}</th>`).join('')}
      </tr>
      <tr class="chart-hdr-row stat-ranges">
        ${h3.map((range, idx) => h0[idx] === '|' ? '' : `<th class="chart-col-range ${activeRollResult?.colIndex === idx ? 'hdr-highlighted' : ''}">${esc(range)}</th>`).join('')}
      </tr>
    </thead>
  `;

  const bodyHtml = `
    <tbody>
      ${chartRows.map((row, rIdx) => `
        <tr class="chart-data-row ${rIdx % 2 === 1 ? 'row-alt' : ''} ${activeRollResult?.rowIndex === rIdx ? 'row-highlighted' : ''}">
          <td class="chart-roll-label ${activeRollResult?.rowIndex === rIdx ? 'roll-lbl-highlighted' : ''}">${esc(row.roll)}</td>
          ${row.cells.map((cellStr, colIdx) => {
            if (cellStr === '|') return '<td class="chart-cell-divider"></td>';
            const [val, color] = cellStr.split(':');
            const isTarget = activeRollResult && activeRollResult.rowIndex === rIdx && activeRollResult.colIndex === colIdx;
            return `<td class="chart-cell cell-${color} ${isTarget ? 'cell-targeted' : ''}">${esc(val || '')}</td>`;
          }).join('')}
        </tr>
      `).join('')}
    </tbody>
  `;

  return `<div class="universal-chart-wrap"><table class="universal-chart-table">${colgroupHtml}${headerHtml}${bodyHtml}</table></div>`;
}

async function rollInitiative(label, bonusVal) {
  const character = currentCharacter();
  const charId = activeCharacterId || Object.entries(state.characters).find(([_, c]) => c === character)?.[0] || null;
  const bonus = parseInt(bonusVal) || 0;
  const charName = character?.name || 'Character';

  const rollId = `roll_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
  if (resetActionTotalRollForCharacter(charId, charName, rollId)) {
    render();
  }

  const timestamp = Date.now();
  let playerId = 'local-player';
  let playerName = user?.name || 'Player';

  if (OBR.isAvailable) {
    try {
      playerId = await OBR.player.getId();
      playerName = await OBR.player.getName();
    } catch (e) {
      console.warn('Failed to get player identity:', e);
    }
  }

  const notation = bonus > 0 ? `1d12 + ${bonus}` : (bonus < 0 ? `1d12 - ${Math.abs(bonus)}` : '1d12');

  const rollInfo = {
    rollId,
    type: 'initiative',
    label,
    bonus,
    charName,
    characterId: charId,
    playerName,
    playerId,
    timestamp
  };

  pendingStatRolls.set(rollId, rollInfo);

  const payload = {
    rollId,
    playerId,
    playerName,
    rollTarget: 'everyone',
    diceNotation: notation,
    diceCounts: { d1: 0, d2: 0, d3: 0, d4: 0, d6: 0, d8: 0, d10: 0, d12: 1, d20: 0, d100: 0, dF: 0 },
    diceIndices: { d1: 0, d2: 0, d3: 0, d4: 0, d6: 0, d8: 0, d10: 0, d12: 0, d20: 0, d100: 0, dF: 0 },
    showResults: true,
    timestamp,
    source: 'dice-plus'
  };

  if (OBR.isAvailable && OBR.broadcast) {
    try {
      await OBR.broadcast.sendMessage('terranova/stat-roll-start', rollInfo, { destination: 'ALL' });
    } catch (e) {}

    try {
      await OBR.broadcast.sendMessage('dice-plus/roll-request', payload, { destination: 'LOCAL' });
      if (OBR.notification?.show) {
        OBR.notification.show(`Rolling Initiative (${label}): ${notation}...`);
      }
    } catch (err) {
      console.error('Failed to send LOCAL dice-plus roll request:', err);
      try {
        await OBR.broadcast.sendMessage('dice-plus/roll-request', payload, { destination: 'ALL' });
      } catch (e) {
        console.error('Failed to broadcast roll request:', e);
      }
    }
  } else {
    const d12 = Math.floor(Math.random() * 12) + 1;
    const total = d12 + bonus;
    displayAndAnnounceInitiativeResult(label, bonus, d12, total, charName, playerName, false, charId, rollId);
  }
}

async function rollInitiativeForCharacter(charId, label, bonusVal) {
  if (user.role !== 'GM') return;
  const character = state.characters[charId];
  const charName = character?.name || 'Character';
  const bonus = parseInt(bonusVal) || 0;

  const rollId = `roll_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
  if (resetActionTotalRollForCharacter(charId, charName, rollId)) {
    render();
  }

  const timestamp = Date.now();
  let playerId = user?.id || 'local-player';
  let playerName = user?.name || 'DM';

  if (OBR.isAvailable) {
    try {
      playerId = await OBR.player.getId();
      playerName = await OBR.player.getName();
    } catch (e) {}
  }

  const notation = bonus > 0 ? `1d12 + ${bonus}` : (bonus < 0 ? `1d12 - ${Math.abs(bonus)}` : '1d12');

  const rollInfo = {
    rollId,
    type: 'initiative',
    label,
    bonus,
    charName,
    characterId: charId,
    playerName,
    playerId,
    timestamp
  };

  pendingStatRolls.set(rollId, rollInfo);

  const payload = {
    rollId,
    playerId,
    playerName,
    rollTarget: 'everyone',
    diceNotation: notation,
    diceCounts: { d1: 0, d2: 0, d3: 0, d4: 0, d6: 0, d8: 0, d10: 0, d12: 1, d20: 0, d100: 0, dF: 0 },
    diceIndices: { d1: 0, d2: 0, d3: 0, d4: 0, d6: 0, d8: 0, d10: 0, d12: 0, d20: 0, d100: 0, dF: 0 },
    showResults: true,
    timestamp,
    source: 'dice-plus'
  };

  if (OBR.isAvailable && OBR.broadcast) {
    try {
      await OBR.broadcast.sendMessage('terranova/stat-roll-start', rollInfo, { destination: 'ALL' });
    } catch (e) {}

    try {
      await OBR.broadcast.sendMessage('dice-plus/roll-request', payload, { destination: 'LOCAL' });
      if (OBR.notification?.show) {
        OBR.notification.show(`Rolling Initiative for ${charName} (${label}): ${notation}...`);
      }
    } catch (err) {
      console.error('Failed to send LOCAL dice-plus roll request:', err);
      try {
        await OBR.broadcast.sendMessage('dice-plus/roll-request', payload, { destination: 'ALL' });
      } catch (e) {}
    }
  } else {
    const d12 = Math.floor(Math.random() * 12) + 1;
    const total = d12 + bonus;
    displayAndAnnounceInitiativeResult(label, bonus, d12, total, charName, playerName, false, charId, rollId);
  }
}

async function rollAllUnassignedInitiative(roundType = 'First round') {
  if (user.role !== 'GM') return;
  const unassigned = Object.entries(state.characters).filter(([id, c]) => {
    const isUnassigned = !c.ownerId && (!state.assignments || !state.assignments[c.ownerId]);
    const inCombat = c.data?.inCombat !== false;
    return isUnassigned && inCombat;
  });

  if (unassigned.length === 0) {
    if (OBR.isAvailable && OBR.notification?.show) {
      OBR.notification.show('No in-combat unassigned (NPC) characters found.');
    }
    return;
  }
  for (let i = 0; i < unassigned.length; i++) {
    const [id, c] = unassigned[i];
    if (i > 0) {
      await new Promise((resolve) => setTimeout(resolve, 6000));
    }
    if (roundType === 'Next Rounds') {
      const speedVal = parseFloat(c.data?.stats?.Speed ?? c.data?.stats?.Movement ?? '6') || 0;
      const nextRoundsBonus = Math.floor(speedVal / 10);
      await rollInitiativeForCharacter(id, 'Next Rounds', nextRoundsBonus);
    } else {
      const numIntuition = parseFloat(c.data?.stats?.Intuition ?? '6') || 0;
      const firstRoundBonus = Math.floor(numIntuition / 10);
      await rollInitiativeForCharacter(id, 'First round', firstRoundBonus);
    }
  }
}

function openActionTotalRollModal() {
  const character = currentCharacter();
  if (!character) return;
  const st = character.data?.stats || {};
  const fighting = parseFloat(st.Fighting ?? st['Combat Capacity'] ?? '6') || 0;
  const strength = parseFloat(st.Strength ?? '6') || 0;
  const agility = parseFloat(st.Agility ?? '6') || 0;
  const endurance = parseFloat(st.Endurance ?? '6') || 0;
  const speed = parseFloat(st.Speed ?? st.Movement ?? '6') || 0;
  const intelligence = parseFloat(st.Intelligence ?? '6') || 0;
  const wisdom = parseFloat(st.Wisdom ?? '6') || 0;
  const intuition = parseFloat(st.Intuition ?? '6') || 0;
  const psyche = parseFloat(st.Psyche ?? '6') || 0;
  const statSum = fighting + strength + agility + endurance + speed + intelligence + wisdom + intuition + psyche;
  const actionTotalInfo = computeActionTotalInfo(statSum);
  if (!actionTotalInfo.canRollRounding) return;
  const preview = resolveUniversalRoll(fighting, 50);
  pendingActionTotalRoll = {
    formatted: actionTotalInfo.formatted,
    roundDown: actionTotalInfo.roundDown,
    roundUp: actionTotalInfo.roundUp,
    fighting,
    rankName: preview.rankName,
    karma: st.Karma ?? '0'
  };
  render();
}

async function rollActionTotalFighting(targetTier = 'standard') {
  const character = currentCharacter();
  if (!character) return;
  if (expireTempCounterStrikeFreeAction(character)) {
    render();
  }
  const charId = activeCharacterId || Object.entries(state.characters).find(([_, c]) => c === character)?.[0] || null;
  const st = character.data?.stats || {};
  const fighting = parseFloat(st.Fighting ?? st['Combat Capacity'] ?? '6') || 0;
  const strength = parseFloat(st.Strength ?? '6') || 0;
  const agility = parseFloat(st.Agility ?? '6') || 0;
  const endurance = parseFloat(st.Endurance ?? '6') || 0;
  const speed = parseFloat(st.Speed ?? st.Movement ?? '6') || 0;
  const intelligence = parseFloat(st.Intelligence ?? '6') || 0;
  const wisdom = parseFloat(st.Wisdom ?? '6') || 0;
  const intuition = parseFloat(st.Intuition ?? '6') || 0;
  const psyche = parseFloat(st.Psyche ?? '6') || 0;
  const statSum = fighting + strength + agility + endurance + speed + intelligence + wisdom + intuition + psyche;
  const actionTotalInfo = computeActionTotalInfo(statSum);
  if (!actionTotalInfo.canRollRounding) return;

  const charName = character.name || 'Character';
  const rollId = `roll_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
  const timestamp = Date.now();
  let playerId = user?.id || 'local-player';
  let playerName = user?.name || 'Player';

  if (OBR.isAvailable) {
    try {
      playerId = await OBR.player.getId();
      playerName = await OBR.player.getName();
    } catch (e) {}
  }

  const actionTotalRoll = {
    rawTenths: actionTotalInfo.rawTenths,
    formatted: actionTotalInfo.formatted,
    roundDown: actionTotalInfo.roundDown,
    roundUp: actionTotalInfo.roundUp
  };

  const normalizedTarget = targetTier === 'yellow' ? 'yellow' : 'standard';

  const rollInfo = {
    rollId,
    type: 'stat',
    statName: `Action Total (${actionTotalInfo.formatted}) — Fighting`,
    statValue: fighting,
    targetTier: normalizedTarget,
    columnShift: 0,
    vsIntensity: null,
    actionTotalRoll,
    charName,
    characterId: charId,
    playerName,
    playerId,
    timestamp
  };

  pendingStatRolls.set(rollId, rollInfo);

  const payload = {
    rollId,
    playerId,
    playerName,
    rollTarget: 'everyone',
    diceNotation: '1d100',
    diceCounts: { d1: 0, d2: 0, d3: 0, d4: 0, d6: 0, d8: 0, d10: 0, d12: 0, d20: 0, d100: 1, dF: 0 },
    diceIndices: { d1: 0, d2: 0, d3: 0, d4: 0, d6: 0, d8: 0, d10: 0, d12: 0, d20: 0, d100: 0, dF: 0 },
    showResults: true,
    timestamp,
    source: 'dice-plus'
  };

  if (OBR.isAvailable && OBR.broadcast) {
    try {
      await OBR.broadcast.sendMessage('terranova/stat-roll-start', rollInfo, { destination: 'ALL' });
    } catch (e) {}

    try {
      await OBR.broadcast.sendMessage('dice-plus/roll-request', payload, { destination: 'LOCAL' });
      if (OBR.notification?.show) {
        const preview = resolveUniversalRoll(fighting, 50);
        const targetNote = normalizedTarget === 'yellow' ? ' [Target: YELLOW / Karma]' : '';
        OBR.notification.show(`Rolling Fighting for Action Total (${actionTotalInfo.formatted})${targetNote} (${fighting} ➔ ${preview.rankName})...`);
      }
    } catch (err) {
      try {
        await OBR.broadcast.sendMessage('dice-plus/roll-request', payload, { destination: 'ALL' });
      } catch (e) {}
    }
  } else {
    const roll = Math.floor(Math.random() * 100) + 1;
    displayAndAnnounceRollResult(
      rollInfo.statName,
      fighting,
      roll,
      charName,
      playerName,
      false,
      rollId,
      normalizedTarget,
      0,
      null,
      null,
      null,
      actionTotalRoll,
      charId
    );
  }
}

async function rollDicePlus(statName) {
  const character = currentCharacter();
  if (expireTempCounterStrikeFreeAction(character)) {
    render();
  }
  const charId = activeCharacterId || Object.entries(state.characters).find(([_, c]) => c === character)?.[0] || null;
  const st = character?.data?.stats || {};
  const rawVal = st[statName] ?? (statName === 'Luck' ? '0' : '6');
  const statValue = parseFloat(rawVal) || 0;
  const charName = character?.name || 'Character';

  const rollId = `roll_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
  const timestamp = Date.now();
  let playerId = 'local-player';
  let playerName = user?.name || 'Player';

  if (OBR.isAvailable) {
    try {
      playerId = await OBR.player.getId();
      playerName = await OBR.player.getName();
    } catch (e) {
      console.warn('Failed to get player identity:', e);
    }
  }

  const rollInfo = {
    rollId,
    type: 'stat',
    statName,
    statValue,
    charName,
    characterId: charId,
    playerName,
    playerId,
    timestamp
  };

  pendingStatRolls.set(rollId, rollInfo);

  const payload = {
    rollId,
    playerId,
    playerName,
    rollTarget: 'everyone',
    diceNotation: '1d100',
    diceCounts: { d1: 0, d2: 0, d3: 0, d4: 0, d6: 0, d8: 0, d10: 0, d12: 0, d20: 0, d100: 1, dF: 0 },
    diceIndices: { d1: 0, d2: 0, d3: 0, d4: 0, d6: 0, d8: 0, d10: 0, d12: 0, d20: 0, d100: 0, dF: 0 },
    showResults: true,
    timestamp,
    source: 'dice-plus'
  };

  if (OBR.isAvailable && OBR.broadcast) {
    try {
      await OBR.broadcast.sendMessage('terranova/stat-roll-start', rollInfo, { destination: 'ALL' });
    } catch (e) {}

    try {
      await OBR.broadcast.sendMessage('dice-plus/roll-request', payload, { destination: 'LOCAL' });
      if (OBR.notification?.show) {
        const preview = resolveUniversalRoll(statValue, 50);
        OBR.notification.show(`Rolling 1D100 for ${statName} (${statValue} ➔ ${preview.rankName})...`);
      }
    } catch (err) {
      console.error('Failed to send LOCAL dice-plus roll request:', err);
      try {
        await OBR.broadcast.sendMessage('dice-plus/roll-request', payload, { destination: 'ALL' });
      } catch (e) {
        console.error('Failed to broadcast roll request:', e);
      }
    }
  } else {
    const roll = Math.floor(Math.random() * 100) + 1;
    displayAndAnnounceRollResult(statName, statValue, roll, charName, playerName, false);
  }
}

function quickAccessSectionHtml(character, numFighting, numStrength, numAgility, numIntuition, numSpeed) {
  const st = character.data.stats || {};
  const statsMap = getCustomRollVariableMap(character);
  character.data.quickAccessWeaponSlot ??= 0;
  character.data.quickAccessSkillSlot ??= 0;
  character.data.quickAccessSpellSlot ??= 0;

  const normalizeTableRows = (stored) => {
    if (Array.isArray(stored)) return stored;
    if (stored && typeof stored === 'object') {
      return Object.keys(stored).sort((a, b) => Number(a) - Number(b)).map((k) => stored[k]);
    }
    return [];
  };

  const rawWeapons = normalizeTableRows(character.data.tables?.Weapons);
  const rawSpecs = normalizeTableRows(character.data.tables?.Specialisations);
  const rawSkills = normalizeTableRows(character.data.tables?.Skills);
  const rawSpells = normalizeTableRows(character.data.tables?.Spell);
  const getTableCell = (row, headers, columnIndex) => {
    if (Array.isArray(row)) return row[columnIndex];
    if (!row || typeof row !== 'object') return undefined;

    const header = headers[columnIndex];
    const normalizedHeader = header?.toLowerCase().replace(/[\s_-]/g, '');
    const matchingEntry = Object.entries(row).find(([key]) =>
      key === String(columnIndex) ||
      key.toLowerCase().replace(/[\s_-]/g, '') === normalizedHeader
    );
    return matchingEntry?.[1];
  };

  let selectedWIdx = character.data.quickAccessWeaponSlot ?? (Array.isArray(character.data.quickAccessWeaponSlots) ? character.data.quickAccessWeaponSlots[0] : 0);
  if (selectedWIdx === undefined || selectedWIdx < 0 || (rawWeapons.length > 0 && selectedWIdx >= rawWeapons.length)) {
    selectedWIdx = 0;
  }

  const optionsHtml = rawWeapons.length === 0
    ? '<option value="0">-- No weapons in Weapons tab --</option>'
    : rawWeapons.map((w, wIdx) => `<option value="${wIdx}" ${wIdx === selectedWIdx ? 'selected' : ''}>${esc(w[0] || `Weapon ${wIdx + 1}`)}</option>`).join('');

  const weaponInfo = getSelectedWeaponDamageInfo(character, selectedWIdx);
  const weapon = weaponInfo.weapon;
  const weaponName = weaponInfo.weaponName;
  const touchStatName = weaponInfo.touchStatName;
  const totalTouchVal = weaponInfo.totalTouchVal;
  const touchCS = weaponInfo.touchCS;
  const total1stBonus = weaponInfo.total1stBonus;
  const totalNextBonus = weaponInfo.totalNextBonus;
  const finalDiceStr = weaponInfo.finalDiceStr;
  const statDmgBonus = weaponInfo.statDmgBonus;
  const specPotentialBonus = weaponInfo.specPotentialBonus;
  const weaponPotentialBonus = weaponInfo.weaponPotentialBonus;
  const totalFlatBonus = weaponInfo.totalFlatBonus;
  const criticalMultiplier = weaponInfo.criticalMultiplier;
  const twoHanded = weaponInfo.twoHanded;

  const weaponTableHtml = `
    <div class="qa-table-card">
      <div class="qa-table-header text-bold">Weapons</div>
      <div class="qa-sub-header">
        <label class="qa-weapon-label">Weapon:
          <select class="qa-weapon-select" data-qa-slot="0">
            ${optionsHtml}
          </select>
        </label>
      </div>
      <!-- Row 1: Initiative Rolls (2 columns) -->
      <div class="qa-grid-2">
        <div class="qa-cell bg-blue rollable-qa-ini" data-roll-initiative="${esc(weaponName)} (1st round)" data-bonus="${total1stBonus}" title="Roll Initiative (1st round): 1D12 + ${total1stBonus}">Ini Roll 1st</div>
        <div class="qa-cell bg-coral rollable-qa-ini" data-roll-initiative="${esc(weaponName)} (Next rounds)" data-bonus="${totalNextBonus}" title="Roll Initiative (Next rounds): 1D12 + ${totalNextBonus}">Ini Roll Next</div>
      </div>
      <!-- Row 2: Attack Rolls (4 columns) -->
      <div class="qa-grid-4">
        <div class="qa-cell bg-gray rollable-qa-btn" data-qa-weapon-attack data-qa-universal-roll="${esc(weaponName)} Attack" data-stat-name="${esc(touchStatName)}" data-stat-val="${totalTouchVal}" data-target-tier="standard" data-cs-level="${touchCS}" title="Roll Standard Attack (${touchStatName}: ${totalTouchVal})">Attack</div>
        <div class="qa-cell bg-green rollable-qa-btn" data-qa-weapon-attack data-qa-universal-roll="${esc(weaponName)} Attack" data-stat-name="${esc(touchStatName)}" data-stat-val="${totalTouchVal}" data-target-tier="green" data-cs-level="${touchCS}" title="Roll Attack [Target: Green] (Total: ${totalTouchVal})">Green</div>
        <div class="qa-cell bg-yellow rollable-qa-btn" data-qa-weapon-attack data-qa-universal-roll="${esc(weaponName)} Attack" data-stat-name="${esc(touchStatName)}" data-stat-val="${totalTouchVal}" data-target-tier="yellow" data-cs-level="${touchCS}" title="Roll Attack [Target: Yellow] (Total: ${totalTouchVal})">Yellow</div>
        <div class="qa-cell bg-red rollable-qa-btn" data-qa-weapon-attack data-qa-universal-roll="${esc(weaponName)} Attack" data-stat-name="${esc(touchStatName)}" data-stat-val="${totalTouchVal}" data-target-tier="red" data-cs-level="${touchCS}" title="Roll Attack [Target: Red] (Total: ${totalTouchVal})">Red</div>
      </div>
      <!-- Row 3: Standard and Critical Damage -->
      <div class="qa-grid-2">
        <div class="qa-cell bg-light text-bold rollable-qa-dmg" data-weapon-name="${esc(weaponName)}" data-dice="${finalDiceStr}" data-base-bonus="${totalFlatBonus}" data-mod-label="" data-mod-bonus="0" title="Click to roll Damage: ${finalDiceStr} + ${totalFlatBonus}">
          <span>Damage: ${finalDiceStr}+${statDmgBonus}+${specPotentialBonus}+${weaponPotentialBonus}</span>
        </div>
        <div class="qa-cell bg-crit-red text-bold rollable-qa-dmg" data-weapon-name="${esc(weaponName)}" data-dice="${finalDiceStr}" data-base-bonus="${totalFlatBonus}" data-mod-label="Critical Damage" data-mod-bonus="0" data-multiplier="${criticalMultiplier}" title="Click to roll Critical Damage (x${criticalMultiplier}): ${finalDiceStr} + ${totalFlatBonus}">
          <span>Critical Damage x${criticalMultiplier}</span>
        </div>
      </div>
    </div>
  `;

  let selectedSkillIdx = character.data.quickAccessSkillSlot ?? 0;
  if (selectedSkillIdx < 0 || (rawSkills.length > 0 && selectedSkillIdx >= rawSkills.length)) {
    selectedSkillIdx = 0;
  }
  const skillOptionsHtml = rawSkills.length === 0
    ? '<option value="0">-- No skills in Skills tab --</option>'
    : rawSkills.map((s, sIdx) => {
      const skillType = String(getTableCell(s, tables.Skills, 1) || '').trim();
      const skillTypeColor = getSkillTypeColor(skillType);
      const skillTypeTextColor = getContrastTextColor(skillTypeColor);
      return `<option value="${sIdx}" data-skill-type="${esc(skillType)}" style="background-color: ${skillTypeColor}; color: ${skillTypeTextColor};" ${sIdx === selectedSkillIdx ? 'selected' : ''}>${esc(getTableCell(s, tables.Skills, 0) || `Skill ${sIdx + 1}`)}</option>`;
    }).join('');

  const skill = (rawSkills.length > 0 && rawSkills[selectedSkillIdx]) ? rawSkills[selectedSkillIdx] : [];
  const skillName = getTableCell(skill, tables.Skills, 0) || (rawSkills.length > 0 ? `Skill ${selectedSkillIdx + 1}` : 'Skill');
  const selectedSkillType = String(getTableCell(skill, tables.Skills, 1) || '').trim();
  const skillActionType = String(getTableCell(skill, tables.Skills, 4) || '').trim();
  const skillActionCostType = parseActionCostType(skillActionType, {
    kind: 'skill',
    name: skillName,
    skillType: selectedSkillType
  }) || '';
  const selectedSkillTypeColor = getSkillTypeColor(selectedSkillType);
  const selectedSkillTypeTextColor = getContrastTextColor(selectedSkillTypeColor);
  const skillFocusCost = getTableCell(skill, tables.Skills, 5);
  const isDependentFocusCost = String(skillFocusCost ?? '').trim().toLowerCase() === 'depend';
  const resolvedFocusCost = isDependentFocusCost
    ? (quickAccessDependentFocusCost ?? 'Depend')
    : skillFocusCost;
  const skillFocusCostLabel = resolvedFocusCost === undefined || resolvedFocusCost === null || String(resolvedFocusCost).trim() === ''
    ? '—'
    : String(resolvedFocusCost);
  const skillStatName = String(Array.isArray(skill) ? (skill[2] || 'Fighting') : (skill?.[2] ?? skill?.Stat ?? skill?.stat ?? 'Fighting')).trim();
  const skillBaseStatVal = parseFloat(st[skillStatName] ?? statsMap[skillStatName] ?? numFighting) || 0;
  const skillSpecialisationName = getTableCell(skill, tables.Skills, 13);
  const skillTouchBonus = getSpecialisationTouchBonus(character, skillSpecialisationName);
  const skillStatVal = skillBaseStatVal + skillTouchBonus;
  const csLevel = parseInt(skill[3]) || 0;
  const baseRank = resolveUniversalRoll(skillStatVal, 50, 0);
  const shiftedRank = resolveUniversalRoll(skillStatVal, 50, csLevel);
  const skillTouchNote = skillTouchBonus ? ` + Touch ${skillTouchBonus}` : '';
  const rankLabel = csLevel !== 0
    ? `${skillStatName}: ${skillBaseStatVal}${skillTouchNote} = ${skillStatVal} ➔ ${shiftedRank.rankName} (Base: ${baseRank.rankName}, CS: ${csLevel > 0 ? '+' + csLevel : csLevel})`
    : `${skillStatName}: ${skillBaseStatVal}${skillTouchNote} = ${skillStatVal} ➔ ${shiftedRank.rankName}`;

  const skillGreenVal = translateFormula(skill[8] || '', statsMap) || skill[8] || '—';
  const skillYellowVal = translateFormula(skill[9] || '', statsMap) || skill[9] || '—';
  const skillRedVal = translateFormula(skill[10] || '', statsMap) || skill[10] || '—';
  const skillNatRedVal = translateFormula(skill[11] || '', statsMap) || skill[11] || '—';
  const skillCritVal = translateFormula(skill[12] || '', statsMap) || skill[12] || '—';

  const skillsTableHtml = `
    <div class="qa-table-card">
      <div class="qa-table-header text-bold">Skills</div>
      <div class="qa-sub-header qa-skill-sub-header">
        <label class="qa-weapon-label">
          <span class="qa-quick-access-cost">Focus cost: ${esc(skillFocusCostLabel)}</span>
          <select class="qa-weapon-select qa-skill-select" data-qa-slot="0" style="background-color: ${selectedSkillTypeColor}; color: ${selectedSkillTypeTextColor};">
            ${skillOptionsHtml}
          </select>
        </label>
        <label class="qa-vs-intensity-label" for="qa-vs-intensity">Vs Intensity:
          <input id="qa-vs-intensity" class="qa-vs-intensity" type="number" step="1" inputmode="numeric" value="${esc(quickAccessVsIntensity)}">
        </label>
      </div>
      <!-- Row 1: 4 columns for Karma target tiers -->
      <div class="qa-grid-4">
        <div class="qa-cell bg-gray rollable-qa-btn" data-qa-skill-roll data-qa-skill-type="${esc(selectedSkillType)}" data-qa-action-type="${esc(skillActionType)}" data-qa-action-cost="${esc(skillActionCostType)}" data-focus-cost-dependent="${isDependentFocusCost}" data-qa-universal-roll="${esc(skillName)}" data-stat-name="${esc(skillStatName)}" data-stat-val="${skillStatVal}" data-touch-bonus="${skillTouchBonus}" data-cs-level="${csLevel}" data-target-tier="standard" title="Roll Standard ${esc(skillName)} (${rankLabel})">No Karma</div>
        <div class="qa-cell bg-green rollable-qa-btn" data-qa-skill-roll data-qa-skill-type="${esc(selectedSkillType)}" data-qa-action-type="${esc(skillActionType)}" data-qa-action-cost="${esc(skillActionCostType)}" data-focus-cost-dependent="${isDependentFocusCost}" data-qa-universal-roll="${esc(skillName)}" data-stat-name="${esc(skillStatName)}" data-stat-val="${skillStatVal}" data-touch-bonus="${skillTouchBonus}" data-cs-level="${csLevel}" data-target-tier="green" title="Roll ${esc(skillName)} [Target: Green] (${rankLabel})">Green</div>
        <div class="qa-cell bg-yellow rollable-qa-btn" data-qa-skill-roll data-qa-skill-type="${esc(selectedSkillType)}" data-qa-action-type="${esc(skillActionType)}" data-qa-action-cost="${esc(skillActionCostType)}" data-focus-cost-dependent="${isDependentFocusCost}" data-qa-universal-roll="${esc(skillName)}" data-stat-name="${esc(skillStatName)}" data-stat-val="${skillStatVal}" data-touch-bonus="${skillTouchBonus}" data-cs-level="${csLevel}" data-target-tier="yellow" title="Roll ${esc(skillName)} [Target: Yellow] (${rankLabel})">Yellow</div>
        <div class="qa-cell bg-red rollable-qa-btn" data-qa-skill-roll data-qa-skill-type="${esc(selectedSkillType)}" data-qa-action-type="${esc(skillActionType)}" data-qa-action-cost="${esc(skillActionCostType)}" data-focus-cost-dependent="${isDependentFocusCost}" data-qa-universal-roll="${esc(skillName)}" data-stat-name="${esc(skillStatName)}" data-stat-val="${skillStatVal}" data-touch-bonus="${skillTouchBonus}" data-cs-level="${csLevel}" data-target-tier="red" title="Roll ${esc(skillName)} [Target: Red] (${rankLabel})">Red</div>
      </div>
      <!-- Row 2: 5 columns for translated outcome values -->
      <div class="qa-grid-5">
        <div class="qa-cell bg-green rollable-qa-effect" data-qa-skill-effect="${isDependentFocusCost}" data-qa-effect-name="${esc(skillName)}" data-qa-tier-label="Green" data-qa-effect-expr="${esc(skill[8] || '')}" title="Click to roll Green: ${esc(skillGreenVal)}">${esc(skillGreenVal)}</div>
        <div class="qa-cell bg-yellow rollable-qa-effect" data-qa-skill-effect="${isDependentFocusCost}" data-qa-effect-name="${esc(skillName)}" data-qa-tier-label="Yellow" data-qa-effect-expr="${esc(skill[9] || '')}" title="Click to roll Yellow: ${esc(skillYellowVal)}">${esc(skillYellowVal)}</div>
        <div class="qa-cell bg-red rollable-qa-effect" data-qa-skill-effect="${isDependentFocusCost}" data-qa-effect-name="${esc(skillName)}" data-qa-tier-label="Red" data-qa-effect-expr="${esc(skill[10] || '')}" title="Click to roll Red: ${esc(skillRedVal)}">${esc(skillRedVal)}</div>
        <div class="qa-cell bg-nat-red rollable-qa-effect" data-qa-skill-effect="${isDependentFocusCost}" data-qa-effect-name="${esc(skillName)}" data-qa-tier-label="Natural Red" data-qa-effect-expr="${esc(skill[11] || '')}" title="Click to roll Natural Red: ${esc(skillNatRedVal)}">${esc(skillNatRedVal)}</div>
        <div class="qa-cell bg-crit-red rollable-qa-effect" data-qa-skill-effect="${isDependentFocusCost}" data-qa-effect-name="${esc(skillName)}" data-qa-tier-label="Critical 100" data-qa-effect-expr="${esc(skill[12] || '')}" title="Click to roll Critical 100: ${esc(skillCritVal)}">${esc(skillCritVal)}</div>
      </div>
    </div>
  `;

  let selectedSpellIdx = character.data.quickAccessSpellSlot ?? 0;
  if (selectedSpellIdx < 0 || (rawSpells.length > 0 && selectedSpellIdx >= rawSpells.length)) {
    selectedSpellIdx = 0;
  }
  const spellOptionsHtml = rawSpells.length === 0
    ? '<option value="0">-- No spells in Spell tab --</option>'
    : rawSpells.map((sp, spIdx) => `<option value="${spIdx}" ${spIdx === selectedSpellIdx ? 'selected' : ''}>${esc(getTableCell(sp, tables.Spell, 0) || `Spell ${spIdx + 1}`)}</option>`).join('');

  const spell = (rawSpells.length > 0 && rawSpells[selectedSpellIdx]) ? rawSpells[selectedSpellIdx] : [];
  const spellName = getTableCell(spell, tables.Spell, 0) || (rawSpells.length > 0 ? `Spell ${selectedSpellIdx + 1}` : 'Spell');
  const spellActionType = String(getTableCell(spell, tables.Spell, 2) || '').trim();
  const spellActionCostType = parseActionCostType(spellActionType, {
    kind: 'spell',
    name: spellName
  }) || '';
  const spellManaCost = getTableCell(spell, tables.Spell, 3);
  const spellManaCostLabel = spellManaCost === undefined || spellManaCost === null || String(spellManaCost).trim() === ''
    ? '—'
    : String(spellManaCost);
  const spellStatName = getTableCell(spell, tables.Spell, 13) || 'Intelligence';
  const spellBaseStatVal = parseFloat(st[spellStatName] ?? statsMap[spellStatName] ?? (spellStatName === 'Intelligence' ? numIntelligence : 0)) || 0;
  const spellSpecialisationName = getTableCell(spell, tables.Spell, 14);
  const spellTouchBonus = getSpecialisationTouchBonus(character, spellSpecialisationName);
  const spellStatVal = spellBaseStatVal + spellTouchBonus;
  const spellRank = resolveUniversalRoll(spellStatVal, 50, 0);
  const spellTouchNote = spellTouchBonus ? ` + Touch ${spellTouchBonus}` : '';
  const spellRankLabel = `${spellStatName}: ${spellBaseStatVal}${spellTouchNote} = ${spellStatVal} ➔ ${spellRank.rankName}`;

  const spellGreen = getTableCell(spell, tables.Spell, 8) || '';
  const spellYellow = getTableCell(spell, tables.Spell, 9) || '';
  const spellRed = getTableCell(spell, tables.Spell, 10) || '';
  const spellNatRed = getTableCell(spell, tables.Spell, 11) || '';
  const spellCrit = getTableCell(spell, tables.Spell, 12) || '';
  const spellGreenVal = translateFormula(spellGreen, statsMap) || spellGreen || '—';
  const spellYellowVal = translateFormula(spellYellow, statsMap) || spellYellow || '—';
  const spellRedVal = translateFormula(spellRed, statsMap) || spellRed || '—';
  const spellNatRedVal = translateFormula(spellNatRed, statsMap) || spellNatRed || '—';
  const spellCritVal = translateFormula(spellCrit, statsMap) || spellCrit || '—';

  const spellsTableHtml = `
    <div class="qa-table-card">
      <div class="qa-table-header text-bold">Spells</div>
      <div class="qa-sub-header qa-spell-sub-header">
        <label class="qa-weapon-label">
          <span class="qa-quick-access-cost">Mana cost: ${esc(spellManaCostLabel)}</span>
          <select class="qa-weapon-select qa-spell-select" data-qa-slot="0">
            ${spellOptionsHtml}
          </select>
        </label>
      </div>
      <!-- Row 1: 4 columns for Karma target tiers -->
      <div class="qa-grid-4">
        <div class="qa-cell bg-gray rollable-qa-btn" data-qa-spell-roll data-qa-action-cost="${esc(spellActionCostType)}" data-qa-universal-roll="${esc(spellName)}" data-stat-name="${esc(spellStatName)}" data-stat-val="${spellStatVal}" data-target-tier="standard" title="Roll Standard ${esc(spellName)} (${spellRankLabel})">No Karma</div>
        <div class="qa-cell bg-green rollable-qa-btn" data-qa-spell-roll data-qa-action-cost="${esc(spellActionCostType)}" data-qa-universal-roll="${esc(spellName)}" data-stat-name="${esc(spellStatName)}" data-stat-val="${spellStatVal}" data-target-tier="green" title="Roll ${esc(spellName)} [Target: Green] (${spellRankLabel})">Green</div>
        <div class="qa-cell bg-yellow rollable-qa-btn" data-qa-spell-roll data-qa-action-cost="${esc(spellActionCostType)}" data-qa-universal-roll="${esc(spellName)}" data-stat-name="${esc(spellStatName)}" data-stat-val="${spellStatVal}" data-target-tier="yellow" title="Roll ${esc(spellName)} [Target: Yellow] (${spellRankLabel})">Yellow</div>
        <div class="qa-cell bg-red rollable-qa-btn" data-qa-spell-roll data-qa-action-cost="${esc(spellActionCostType)}" data-qa-universal-roll="${esc(spellName)}" data-stat-name="${esc(spellStatName)}" data-stat-val="${spellStatVal}" data-target-tier="red" title="Roll ${esc(spellName)} [Target: Red] (${spellRankLabel})">Red</div>
      </div>
      <!-- Row 2: 5 columns for translated outcome values -->
      <div class="qa-grid-5">
        <div class="qa-cell bg-green rollable-qa-effect" data-qa-effect-name="${esc(spellName)}" data-qa-tier-label="Green" data-qa-effect-expr="${esc(spellGreenVal)}" title="Click to roll Green: ${esc(spellGreenVal)}">${esc(spellGreenVal)}</div>
        <div class="qa-cell bg-yellow rollable-qa-effect" data-qa-effect-name="${esc(spellName)}" data-qa-tier-label="Yellow" data-qa-effect-expr="${esc(spellYellowVal)}" title="Click to roll Yellow: ${esc(spellYellowVal)}">${esc(spellYellowVal)}</div>
        <div class="qa-cell bg-red rollable-qa-effect" data-qa-effect-name="${esc(spellName)}" data-qa-tier-label="Red" data-qa-effect-expr="${esc(spellRedVal)}" title="Click to roll Red: ${esc(spellRedVal)}">${esc(spellRedVal)}</div>
        <div class="qa-cell bg-nat-red rollable-qa-effect" data-qa-effect-name="${esc(spellName)}" data-qa-tier-label="Natural Red" data-qa-effect-expr="${esc(spellNatRedVal)}" title="Click to roll Natural Red: ${esc(spellNatRedVal)}">${esc(spellNatRedVal)}</div>
        <div class="qa-cell bg-crit-red rollable-qa-effect" data-qa-effect-name="${esc(spellName)}" data-qa-tier-label="Critical 100" data-qa-effect-expr="${esc(spellCritVal)}" title="Click to roll Critical 100: ${esc(spellCritVal)}">${esc(spellCritVal)}</div>
      </div>
    </div>
  `;

  const effectsCardHtml = `
    <div class="qa-table-card qa-effects-card">
      <div class="qa-table-header text-bold">Effets</div>
      <div class="qa-effects-body">
        <label class="qa-effect-option${quickAccessD100Mode === 'chance' ? ' is-active' : ''}">
          <input type="checkbox" class="qa-d100-mode" data-qa-d100-mode="chance" ${quickAccessD100Mode === 'chance' ? 'checked' : ''}> Effet de chance
        </label>
        <label class="qa-effect-option${quickAccessD100Mode === 'malchance' ? ' is-active' : ''}">
          <input type="checkbox" class="qa-d100-mode" data-qa-d100-mode="malchance" ${quickAccessD100Mode === 'malchance' ? 'checked' : ''}> Effet de malchance
        </label>
        <label class="qa-effect-option${quickAccessOpportunityAttack ? ' is-active' : ''}">
          <input type="checkbox" class="qa-opportunity-attack" ${quickAccessOpportunityAttack ? 'checked' : ''}> Attaque d'opportunité
        </label>
        <label class="qa-effect-option${quickAccessFreeBlock ? ' is-active' : ''}">
          <input type="checkbox" class="qa-free-block" ${quickAccessFreeBlock ? 'checked' : ''}> Free block
        </label>
        <label class="qa-effect-option${quickAccessCombo ? ' is-active' : ''}">
          <input type="checkbox" class="qa-combo" ${quickAccessCombo ? 'checked' : ''}> Combo
        </label>
      </div>
    </div>
  `;

  return `
    <div class="quick-access-section">
      <div class="quick-access-title-row">
        <h3 class="quick-access-main-title">⚡ Quick Access</h3>
      </div>
      ${effectsCardHtml}
      <div class="qa-separator"></div>
      ${weaponTableHtml}
      <div class="qa-separator"></div>
      ${skillsTableHtml}
      <div class="qa-separator"></div>
      ${spellsTableHtml}
    </div>
  `;
}

function resolveManaPoolColor(raw) {
  if (!raw) return '#d9d2e9';
  const clean = raw.trim().toLowerCase();
  const presets = {
    purple: '#d9d2e9',
    violet: '#d9d2e9',
    pourpre: '#d9d2e9',
    blue: '#cfe2f3',
    bleu: '#cfe2f3',
    green: '#b6d7a8',
    vert: '#b6d7a8',
    red: '#f4cccc',
    rouge: '#f4cccc',
    coral: '#f4cccc',
    corail: '#f4cccc',
    yellow: '#fff2cc',
    jaune: '#fff2cc',
    orange: '#fce5cd',
    cyan: '#d0e0e3',
    teal: '#d0e0e3',
    turquoise: '#d0e0e3',
    pink: '#ead1dc',
    rose: '#ead1dc',
    magenta: '#ead1dc',
    gray: '#d9d9d9',
    grey: '#d9d9d9',
    gris: '#d9d9d9',
    white: '#ffffff',
    blanc: '#ffffff',
    black: '#333333',
    noir: '#333333'
  };
  return presets[clean] || raw.trim();
}

function getContrastTextColor(color) {
  try {
    const temp = document.createElement('div');
    temp.style.color = color;
    document.body.appendChild(temp);
    const rgb = window.getComputedStyle(temp).color;
    document.body.removeChild(temp);
    const match = rgb.match(/\d+/g);
    if (match && match.length >= 3) {
      const r = parseInt(match[0], 10);
      const g = parseInt(match[1], 10);
      const b = parseInt(match[2], 10);
      const yiq = ((r * 299) + (g * 587) + (b * 114)) / 1000;
      return yiq >= 135 ? '#1a1e1b' : '#ffffff';
    }
  } catch (e) {}
  return '#1a1e1b';
}

function parseManaPoolIntegerSum(val) {
  if (val == null) return 0;
  const lines = String(val).split('\n');
  let sum = 0;
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed) {
      const parsed = parseInt(trimmed, 10);
      if (!isNaN(parsed)) {
        sum += parsed;
      }
    }
  }
  return sum;
}

function getAllManaPoolsSum(character) {
  if (!character?.data) return 0;
  const st = character.data.stats || {};
  let total = parseManaPoolIntegerSum(st.ManaPoolBonus ?? '0');
  const customPools = Array.isArray(character.data.customManaPools) ? character.data.customManaPools : [];
  for (const pool of customPools) {
    total += parseManaPoolIntegerSum(pool.value ?? '0');
  }
  return total;
}

function customManaPoolsHtml(character, isManaEmergency = false) {
  const pools = Array.isArray(character?.data?.customManaPools) ? character.data.customManaPools : [];
  if (pools.length === 0) return '';

  const rows = [];
  for (let i = 0; i < pools.length; i += 3) {
    const chunk = pools.slice(i, i + 3);
    const rowHtml = `
      <div class="excel-row custom-mana-pool-row">
        ${chunk.map((pool, chunkIdx) => {
          const globalIdx = i + chunkIdx;
          const color = resolveManaPoolColor(pool.color || 'purple');
          const textColor = getContrastTextColor(color);
          const isLastInRow = chunkIdx === chunk.length - 1 && chunk.length === 3;
          return `
            <div class="excel-cell text-bold banner-cell custom-mp-banner" style="background-color: ${esc(color)}; color: ${textColor};">
              <button type="button" class="custom-mp-delete-btn" data-delete-custom-mp="${globalIdx}" title="Delete this mana pool (Supprimer ce mana pool)">&times;</button>
              <div class="custom-mp-title-wrap">
                <input type="text" class="custom-mp-title-input" data-path="customManaPools.${globalIdx}.name" value="${esc(pool.name || `Mana ${globalIdx + 1}`)}" placeholder="Mana Pool" style="color: inherit;" />
                <span class="custom-mp-icon">✨</span>
              </div>
            </div>
            <div class="excel-cell bg-light input-cell custom-mp-input-cell${isManaEmergency ? ' mana-emergency' : ''}"${isLastInRow ? ' style="border-right: 0;"' : ''}>
              ${editable(`customManaPools.${globalIdx}.value`, pool.value ?? '0', 'stat-input-cell mana-pool-input', '0')}
            </div>
          `;
        }).join('')}
        ${chunk.length < 3 ? Array.from({ length: 3 - chunk.length }).map((_, emptyIdx) => `
          <div class="excel-cell bg-light custom-mp-empty-banner"></div>
          <div class="excel-cell bg-light custom-mp-empty-input"${emptyIdx === (2 - chunk.length) ? ' style="border-right: 0;"' : ''}></div>
        `).join('') : ''}
      </div>
    `;
    rows.push(rowHtml);
  }

  return rows.join('');
}

function statsPage(character) {
  const st = character.data.stats || {};
  const fighting = st.Fighting ?? st['Combat Capacity'] ?? '6';
  const strength = st.Strength ?? '6';
  const agility = st.Agility ?? '6';
  const endurance = st.Endurance ?? '6';
  const speed = st.Speed ?? st.Movement ?? '6';
  const intelligence = st.Intelligence ?? '6';
  const wisdom = st.Wisdom ?? '6';
  const intuition = st.Intuition ?? '6';
  const psyche = st.Psyche ?? '6';
  const luck = st.Luck ?? '0';
  const karma = st.Karma ?? '0';

  const combatCapacityBonus = st.CombatCapacityBonus ?? '0';
  const manaPoolBonus = st.ManaPoolBonus ?? '0';
  const focus = st.Focus ?? '0';
  const fullRestante = st.FullRestante ?? '0';
  const freeRestante = st.FreeRestante ?? '0';
  const freeBlock = st.FreeBlock ?? '0';
  const combo = st.Combo ?? '0';

  const numFighting = parseFloat(fighting) || 0;
  const numStrength = parseFloat(strength) || 0;
  const numAgility = parseFloat(agility) || 0;
  const numEndurance = parseFloat(endurance) || 0;
  const numSpeed = parseFloat(speed) || 0;
  const numIntelligence = parseFloat(intelligence) || 0;
  const numWisdom = parseFloat(wisdom) || 0;
  const numIntuition = parseFloat(intuition) || 0;
  const numPsyche = parseFloat(psyche) || 0;

  const movement = 4 + Math.floor(numSpeed / 10);
  const combatCapacityTotal = numStrength + numAgility + numEndurance + numSpeed;
  const manaPoolTotal = numIntelligence + numWisdom + numIntuition + numPsyche;
  const totalManaInputs = getAllManaPoolsSum(character);
  const isManaEmergency = totalManaInputs > manaPoolTotal;
  const statSum = numFighting + numStrength + numAgility + numEndurance + numSpeed + numIntelligence + numWisdom + numIntuition + numPsyche;
  const karmaLevel = Math.floor(statSum / 9);
  const actionTotalInfo = computeActionTotalInfo(statSum);
  const actionTotal = actionTotalInfo.formatted;
  const resolvedActionRoll = getResolvedActionTotalRoll(character, actionTotalInfo);
  const actionTotalClickable = actionTotalInfo.canRollRounding;
  const actionTotalBlinking = actionTotalClickable && !resolvedActionRoll;
  const actionTotalClasses = `${actionTotalClickable ? ' action-total-clickable' : ''}${actionTotalBlinking ? ' action-total-blink' : ''}`;
  const actionTotalAttrs = actionTotalClickable ? ' data-roll-action-total="true"' : '';
  const actionTotalTitle = actionTotalClickable
    ? (resolvedActionRoll
      ? `Action Total: ${resolvedActionRoll.resolvedActions} (${actionTotal}, ${resolvedActionRoll.direction}${resolvedActionRoll.karmaCost > 0 ? `, Karma: ${resolvedActionRoll.karmaCost}` : ''}) — Cliquer pour relancer Fighting`
      : `Action Total (${actionTotal}): Cliquer pour lancer Fighting (Blanc/Vert = ${actionTotalInfo.roundDown}, Jaune+ = ${actionTotalInfo.roundUp})`)
    : '';
  const actionTotalTitleAttr = actionTotalTitle ? ` title="${esc(actionTotalTitle)}"` : '';
  const actionTotalDisplayValue = resolvedActionRoll ? resolvedActionRoll.resolvedActions : actionTotal;
  const actionTotalRawText = resolvedActionRoll ? `(${actionTotal})` : '';

  return `<div class="stats-page-layout">
    <div class="stats-left-panel">
      ${rollResultBannerHtml()}
      <div class="excel-stats-grid">
        <!-- Row 1: Fighting, Luck, Movement -->
        <div class="excel-row">
          <div class="excel-cell bg-gray text-bold label-cell rollable-stat" data-roll-stat="Fighting" title="Click to roll 1D100 for Fighting">Fighting</div>
          <div class="excel-cell bg-light input-cell">${editable('stats.Fighting', fighting, 'stat-input-cell', '6')}</div>
          <div class="excel-cell bg-green text-bold label-cell rollable-stat" data-roll-stat="Luck" title="Click to roll 1D100 for Luck">Luck</div>
          <div class="excel-cell bg-light input-cell">${editable('stats.Luck', luck, 'stat-input-cell', '0')}</div>
          <div class="excel-cell bg-coral text-bold label-cell">Movement</div>
          <div class="excel-cell bg-light calc-cell"><span class="auto-value" id="calc-movement">${movement}</span></div>
        </div>

        <div class="excel-spacer-row"></div>

        <!-- Rows 3-10: Main Stats (Left), Combat Capacity & Mana Pool (Middle, aligned with Luck), Karma (Right, full height) -->
        <div class="excel-main-stats-block">
          <!-- Col 1-2: Physical & Mental Stats -->
          <div class="main-stats-col">
            <div class="excel-row mini-row">
              <div class="excel-cell bg-coral text-bold label-cell rollable-stat" data-roll-stat="Strength" title="Click to roll 1D100 for Strength">Strength</div>
              <div class="excel-cell bg-light input-cell">${editable('stats.Strength', strength, 'stat-input-cell', '6')}</div>
            </div>
            <div class="excel-row mini-row">
              <div class="excel-cell bg-coral text-bold label-cell rollable-stat" data-roll-stat="Agility" title="Click to roll 1D100 for Agility">Agility</div>
              <div class="excel-cell bg-light input-cell">${editable('stats.Agility', agility, 'stat-input-cell', '6')}</div>
            </div>
            <div class="excel-row mini-row">
              <div class="excel-cell bg-coral text-bold label-cell rollable-stat" data-roll-stat="Endurance" title="Click to roll 1D100 for Endurance">Endurance</div>
              <div class="excel-cell bg-light input-cell">${editable('stats.Endurance', endurance, 'stat-input-cell', '6')}</div>
            </div>
            <div class="excel-row mini-row">
              <div class="excel-cell bg-coral text-bold label-cell rollable-stat" data-roll-stat="Speed" title="Click to roll 1D100 for Speed">Speed</div>
              <div class="excel-cell bg-light input-cell">${editable('stats.Speed', speed, 'stat-input-cell', '6')}</div>
            </div>
            <div class="excel-row mini-row">
              <div class="excel-cell bg-blue text-bold label-cell rollable-stat" data-roll-stat="Intelligence" title="Click to roll 1D100 for Intelligence">Intelligence</div>
              <div class="excel-cell bg-light input-cell">${editable('stats.Intelligence', intelligence, 'stat-input-cell', '6')}</div>
            </div>
            <div class="excel-row mini-row">
              <div class="excel-cell bg-blue text-bold label-cell rollable-stat" data-roll-stat="Wisdom" title="Click to roll 1D100 for Wisdom">Wisdom</div>
              <div class="excel-cell bg-light input-cell">${editable('stats.Wisdom', wisdom, 'stat-input-cell', '6')}</div>
            </div>
            <div class="excel-row mini-row">
              <div class="excel-cell bg-blue text-bold label-cell rollable-stat" data-roll-stat="Intuition" title="Click to roll 1D100 for Intuition">Intuition</div>
              <div class="excel-cell bg-light input-cell">${editable('stats.Intuition', intuition, 'stat-input-cell', '6')}</div>
            </div>
            <div class="excel-row mini-row">
              <div class="excel-cell bg-blue text-bold label-cell rollable-stat" data-roll-stat="Psyche" title="Click to roll 1D100 for Psyche">Psyche</div>
              <div class="excel-cell bg-light input-cell">${editable('stats.Psyche', psyche, 'stat-input-cell', '6')}</div>
            </div>
          </div>

          <!-- Col 3-4: Combat Capacity (top) & Mana Pool (bottom) aligned with Luck -->
          <div class="pools-col">
            <!-- Top Half: Combat Capacity -->
            <div class="pool-box cc-box">
              <div class="excel-cell bg-coral text-bold banner-cell">
                <span class="banner-title text-bold">Combat Capacity</span>
                <span class="banner-icon">❤️❤️❤️</span>
              </div>
              <div class="pool-values-col">
                <div class="excel-cell bg-light input-cell pool-val-top">${editable('stats.CombatCapacityBonus', combatCapacityBonus, 'stat-input-cell', '0')}</div>
                <div class="excel-cell bg-coral calc-cell pool-val-bottom text-bold"><span class="auto-big-value" id="calc-combat-capacity">${combatCapacityTotal}</span></div>
              </div>
            </div>

            <!-- Bottom Half: Mana Pool -->
            <div class="pool-box mp-box">
              <div class="excel-cell bg-blue text-bold banner-cell">
                <span class="banner-title text-bold">Mana Pool</span>
                <span class="banner-icon">✨✨✨</span>
                <button type="button" class="add-mana-pool-btn" id="add-mana-pool-btn" title="Add new Mana Pool (Ajouter une réserve de mana)">+ Mana Pool</button>
              </div>
              <div class="pool-values-col">
                <div class="excel-cell bg-light input-cell pool-val-top${isManaEmergency ? ' mana-emergency' : ''}">${editable('stats.ManaPoolBonus', manaPoolBonus, 'stat-input-cell mana-pool-input', '0')}</div>
                <div class="excel-cell bg-blue calc-cell pool-val-bottom text-bold${isManaEmergency ? ' mana-emergency' : ''}"${isManaEmergency ? ` title="Mana Emergency! Total (${totalManaInputs}) exceeds Maximum (${manaPoolTotal})"` : ''}><span class="auto-big-value" id="calc-mana-pool">${manaPoolTotal}</span></div>
              </div>
            </div>
          </div>

          <!-- Col 5-6: Karma spanning the full height of Combat Capacity + Mana Pool -->
          <div class="karma-col">
            <div class="excel-cell bg-purple text-bold banner-cell karma-banner">
              <span class="banner-title text-bold">Karma</span>
            </div>
            <div class="pool-values-col karma-values">
              <div class="excel-cell bg-light input-cell pool-val-top">${editable('stats.Karma', karma, 'stat-input-cell', '0')}</div>
              <div class="excel-cell bg-purple calc-cell pool-val-bottom text-bold"><span class="auto-big-value" id="calc-karma-level">${karmaLevel}</span></div>
            </div>
          </div>
        </div>

        ${customManaPoolsHtml(character, isManaEmergency)}

        <div class="excel-spacer-row"></div>

        <!-- Rows 12-14: Actions & Focus (Initiative bonuses stay calculated in background) -->
        <div class="excel-initiative-block">
          <!-- Col 1-4: Action Total, Full Restante, Free Restante, Free Block, Combo -->
          <div class="actions-summary-col">
            <div class="excel-cell bg-peach text-bold label-cell actions-total-label actions-row-divider">Action Total</div>
            <div class="excel-cell bg-peach text-bold calc-cell actions-row-end actions-row-divider action-total-cell${actionTotalClasses}"${actionTotalAttrs}${actionTotalTitleAttr}><span class="auto-value" id="calc-action-total">${actionTotalDisplayValue}</span><span class="action-total-raw" id="calc-action-total-raw">${actionTotalRawText}</span></div>

            <div class="excel-cell bg-peach text-bold label-cell action-label-with-use actions-row-divider">
              <span class="action-label-text">Full Restante</span>
              <button type="button" class="action-use-btn" data-use-action="full" title="Utiliser 1 action Full"${!canEditCurrent() ? ' disabled' : ''}>USE</button>
            </div>
            <div class="excel-cell bg-light input-cell actions-row-divider">${editable('stats.FullRestante', fullRestante, 'stat-input-cell', '0')}</div>
            <div class="excel-cell bg-peach text-bold label-cell actions-row-divider">Free Block</div>
            <div class="excel-cell bg-light input-cell actions-row-end actions-row-divider">${editable('stats.FreeBlock', freeBlock, 'stat-input-cell', '0')}</div>

            <div class="excel-cell bg-peach text-bold label-cell action-label-with-use">
              <span class="action-label-text">Free Restante</span>
              <button type="button" class="action-use-btn" data-use-action="free" title="Utiliser 1 action Free"${!canEditCurrent() ? ' disabled' : ''}>USE</button>
            </div>
            <div class="excel-cell bg-light input-cell${character.data?.tempCounterStrikeFreeAction ? ' temp-counter-strike-active' : ''}"${character.data?.tempCounterStrikeFreeAction ? ' title="Inclut +1 Free Action temporaire pour Counter Strike (perdue si un autre jet est fait avant)"' : ''}>${editable('stats.FreeRestante', freeRestante, 'stat-input-cell', '0')}</div>
            <div class="excel-cell bg-peach text-bold label-cell">Combo</div>
            <div class="excel-cell bg-light input-cell actions-row-end">${editable('stats.Combo', combo, 'stat-input-cell', '0')}</div>
          </div>

          <!-- Col 5-6: Focus (full contour and height) -->
          <div class="focus-col">
            <div class="excel-cell bg-yellow text-bold banner-cell focus-label">
              <span class="banner-title text-bold">Focus</span>
              <span class="banner-icon" style="font-size: calc(10px * var(--font-scale, 1)); font-weight: normal; color: #555850;">(10 Maximum)</span>
            </div>
            <div class="excel-cell bg-light input-cell focus-input">
              ${editable('stats.Focus', focus, 'stat-input-cell', '0')}
            </div>
          </div>
        </div>

      </div>

      ${quickAccessSectionHtml(character, numFighting, numStrength, numAgility, numIntuition, numSpeed)}
    </div>

    <div class="stats-right-panel">
      <div class="universal-chart-card">
        <h3 class="chart-heading">Universal Chart (Table Universelle)</h3>
        ${universalChartTableHtml()}
      </div>
    </div>
  </div>`;
}

function updateStatsCalculations() {
  const character = currentCharacter();
  if (!character || activeTab !== 'Stats') return;

  const st = character.data.stats || {};
  const fighting = parseFloat(st.Fighting ?? st['Combat Capacity'] ?? '6') || 0;
  const strength = parseFloat(st.Strength ?? '6') || 0;
  const agility = parseFloat(st.Agility ?? '6') || 0;
  const endurance = parseFloat(st.Endurance ?? '6') || 0;
  const speed = parseFloat(st.Speed ?? st.Movement ?? '6') || 0;
  const intelligence = parseFloat(st.Intelligence ?? '6') || 0;
  const wisdom = parseFloat(st.Wisdom ?? '6') || 0;
  const intuition = parseFloat(st.Intuition ?? '6') || 0;
  const psyche = parseFloat(st.Psyche ?? '6') || 0;

  const movement = 4 + Math.floor(speed / 10);
  const combatCapacityTotal = strength + agility + endurance + speed;
  const manaPoolTotal = intelligence + wisdom + intuition + psyche;
  const statSum = fighting + strength + agility + endurance + speed + intelligence + wisdom + intuition + psyche;
  const karmaLevel = Math.floor(statSum / 9);
  const actionTotalInfo = computeActionTotalInfo(statSum);
  const actionTotal = actionTotalInfo.formatted;
  if (character.data?.actionTotalRoll && (!actionTotalInfo.canRollRounding || character.data.actionTotalRoll.rawTenths !== actionTotalInfo.rawTenths)) {
    delete character.data.actionTotalRoll;
  }
  const resolvedActionRoll = getResolvedActionTotalRoll(character, actionTotalInfo);

  const moveEl = app.querySelector('#calc-movement');
  if (moveEl) moveEl.textContent = movement;

  const ccEl = app.querySelector('#calc-combat-capacity');
  if (ccEl) ccEl.textContent = combatCapacityTotal;

  const karmaEl = app.querySelector('#calc-karma-level');
  if (karmaEl) karmaEl.textContent = karmaLevel;

  const manaEl = app.querySelector('#calc-mana-pool');
  if (manaEl) manaEl.textContent = manaPoolTotal;

  const totalManaInputs = getAllManaPoolsSum(character);
  const isManaEmergency = totalManaInputs > manaPoolTotal;

  const mpCalcCell = app.querySelector('.mp-box .calc-cell');
  const mpTopCell = app.querySelector('.mp-box .pool-val-top');
  const customMpCells = app.querySelectorAll('.custom-mp-input-cell');

  if (isManaEmergency) {
    mpCalcCell?.classList.add('mana-emergency');
    mpTopCell?.classList.add('mana-emergency');
    customMpCells.forEach((c) => c.classList.add('mana-emergency'));
    if (mpCalcCell) {
      mpCalcCell.title = `Mana Emergency! Total (${totalManaInputs}) exceeds Maximum (${manaPoolTotal})`;
    }
  } else {
    mpCalcCell?.classList.remove('mana-emergency');
    mpTopCell?.classList.remove('mana-emergency');
    customMpCells.forEach((c) => c.classList.remove('mana-emergency'));
    if (mpCalcCell) {
      mpCalcCell.title = '';
    }
  }

  const actEl = app.querySelector('#calc-action-total');
  if (actEl) actEl.textContent = resolvedActionRoll ? resolvedActionRoll.resolvedActions : actionTotal;
  const actRawEl = app.querySelector('#calc-action-total-raw');
  if (actRawEl) actRawEl.textContent = resolvedActionRoll ? `(${actionTotal})` : '';
  const actionTotalClickable = actionTotalInfo.canRollRounding;
  const actionTotalBlinking = actionTotalClickable && !resolvedActionRoll;
  const actionTotalTitle = actionTotalClickable
    ? (resolvedActionRoll
      ? `Action Total: ${resolvedActionRoll.resolvedActions} (${actionTotal}, ${resolvedActionRoll.direction}${resolvedActionRoll.karmaCost > 0 ? `, Karma: ${resolvedActionRoll.karmaCost}` : ''}) — Cliquer pour relancer Fighting`
      : `Action Total (${actionTotal}): Cliquer pour lancer Fighting (Blanc/Vert = ${actionTotalInfo.roundDown}, Jaune+ = ${actionTotalInfo.roundUp})`)
    : '';
  app.querySelectorAll('.action-total-cell').forEach((cell) => {
    cell.classList.toggle('action-total-clickable', actionTotalClickable);
    cell.classList.toggle('action-total-blink', actionTotalBlinking);
    if (actionTotalClickable) {
      cell.dataset.rollActionTotal = 'true';
      cell.title = actionTotalTitle;
    } else {
      delete cell.dataset.rollActionTotal;
      cell.title = '';
    }
  });

  const selectedWIdx = character.data?.quickAccessWeaponSlot ?? (Array.isArray(character?.data?.quickAccessWeaponSlots) ? character.data.quickAccessWeaponSlots[0] : 0);
  const weaponInfo = getSelectedWeaponDamageInfo(character, selectedWIdx);
  const qa1stIniBtn = app.querySelector('.rollable-qa-ini[data-roll-initiative$="(1st round)"]');
  if (qa1stIniBtn) {
    qa1stIniBtn.dataset.bonus = weaponInfo.total1stBonus;
    qa1stIniBtn.title = `Roll Initiative (1st round): 1D12 + ${weaponInfo.total1stBonus}`;
  }
  const qaNextIniBtn = app.querySelector('.rollable-qa-ini[data-roll-initiative$="(Next rounds)"]');
  if (qaNextIniBtn) {
    qaNextIniBtn.dataset.bonus = weaponInfo.totalNextBonus;
    qaNextIniBtn.title = `Roll Initiative (Next rounds): 1D12 + ${weaponInfo.totalNextBonus}`;
  }

  const statsMap = getCharacterStatsMap(character);
  app.querySelectorAll('.formula-cell').forEach((cell) => {
    const ta = cell.querySelector('.formula-input');
    const resultTextEl = cell.querySelector('.formula-result-text');
    if (ta && resultTextEl) {
      const val = ta.value;
      const hasVal = Boolean(val && val.trim());
      const variables = ta.classList.contains('formula-autocomplete-input')
        ? getCustomRollVariableMap(character)
        : statsMap;
      const translated = translateFormula(val, variables);
      resultTextEl.textContent = hasVal ? (translated || val) : '—';
      if (hasVal) {
        resultTextEl.classList.remove('formula-result-empty');
      } else {
        resultTextEl.classList.add('formula-result-empty');
      }
    }
  });
}

function universalChartPage() {
  return `<section><h2 class="section-title">Universale Chart</h2>${rollResultBannerHtml()}${universalChartTableHtml()}</section>`;
}

function rollsAndIniPage() {
  const characters = Object.entries(state.characters || {});
  const trackerMap = state.initiativeTracker || {};

  const allEntriesMap = new Map();

  characters.forEach(([id, c]) => {
    const isAssigned = Boolean(c.ownerId);
    let ownerName = 'Unassigned (NPC)';
    if (isAssigned) {
      const p = players.find((pl) => pl.id === c.ownerId) || state.knownPlayers?.[c.ownerId];
      ownerName = p ? p.name : (c.ownerName || (c.ownerId === user.id ? user.name : 'Player'));
    }
    const intuitionVal = parseFloat(c.data?.stats?.Intuition ?? '6') || 0;
    const speedVal = parseFloat(c.data?.stats?.Speed ?? c.data?.stats?.Movement ?? '6') || 0;
    const firstRoundBonus = Math.floor(intuitionVal / 10);
    const nextRoundsBonus = Math.floor(speedVal / 10);

    const tracked = trackerMap[id] || Object.values(trackerMap).find((t) => t.charName === c.name);
    const inCombat = isAssigned ? true : (c.data?.inCombat !== false && tracked?.inCombat !== false);

    allEntriesMap.set(id, {
      characterId: id,
      charName: c.name || 'Unnamed',
      isAssigned,
      ownerName,
      inCombat,
      firstRoundBonus,
      nextRoundsBonus,
      hasRolled: tracked && typeof tracked.total === 'number',
      total: tracked?.total,
      d12: tracked?.d12,
      bonus: tracked?.bonus,
      label: tracked?.label,
      timestamp: tracked?.timestamp || 0
    });
  });

  Object.entries(trackerMap).forEach(([tId, tVal]) => {
    const existingKey = Array.from(allEntriesMap.keys()).find((k) => k === tId || allEntriesMap.get(k).charName === tVal.charName);
    if (!existingKey && tVal) {
      const isAssigned = Boolean(tVal.isAssigned);
      const inCombat = isAssigned ? true : (tVal.inCombat !== false);
      allEntriesMap.set(tId, {
        characterId: tId,
        charName: tVal.charName || 'Character',
        isAssigned,
        ownerName: tVal.playerName || (isAssigned ? 'Assigned' : 'Unassigned (NPC)'),
        inCombat,
        firstRoundBonus: tVal.bonus ?? 0,
        nextRoundsBonus: 0,
        hasRolled: typeof tVal.total === 'number',
        total: tVal.total,
        d12: tVal.d12,
        bonus: tVal.bonus,
        label: tVal.label,
        timestamp: tVal.timestamp || 0
      });
    }
  });

  const allEntries = Array.from(allEntriesMap.values());

  const inCombatRolled = allEntries
    .filter((e) => e.inCombat && e.hasRolled)
    .sort((a, b) => (b.total - a.total) || (b.bonus - a.bonus) || a.charName.localeCompare(b.charName));

  const inCombatUnrolled = allEntries
    .filter((e) => e.inCombat && !e.hasRolled)
    .sort((a, b) => a.charName.localeCompare(b.charName));

  const outOfCombatList = allEntries
    .filter((e) => !e.inCombat)
    .sort((a, b) => a.charName.localeCompare(b.charName));

  let sortedIniList;
  if (!iniSortState || iniSortState.colKey === 'order') {
    if (iniSortState?.direction === 'desc') {
      sortedIniList = [...inCombatRolled.slice().reverse(), ...inCombatUnrolled.slice().reverse(), ...outOfCombatList.slice().reverse()];
    } else {
      sortedIniList = [...inCombatRolled, ...inCombatUnrolled, ...outOfCombatList];
    }
  } else if (iniSortState.colKey === 'charName') {
    sortedIniList = [...allEntries].sort((a, b) => compareValues(a.charName, b.charName, iniSortState.direction));
  } else if (iniSortState.colKey === 'status') {
    sortedIniList = [...allEntries].sort((a, b) => {
      const statusA = a.isAssigned ? (a.ownerName || 'Player') : (a.inCombat ? 'NPC (In Combat)' : 'NPC (Out of Combat)');
      const statusB = b.isAssigned ? (b.ownerName || 'Player') : (b.inCombat ? 'NPC (In Combat)' : 'NPC (Out of Combat)');
      return compareValues(statusA, statusB, iniSortState.direction);
    });
  } else if (iniSortState.colKey === 'mods') {
    sortedIniList = [...allEntries].sort((a, b) => compareValues(a.firstRoundBonus, b.firstRoundBonus, iniSortState.direction));
  } else if (iniSortState.colKey === 'result') {
    sortedIniList = [...allEntries].sort((a, b) => compareValues(a.hasRolled ? a.total : null, b.hasRolled ? b.total : null, iniSortState.direction));
  } else {
    sortedIniList = [...inCombatRolled, ...inCombatUnrolled, ...outOfCombatList];
  }

  const inCombatEntries = allEntries.filter((e) => e.inCombat);
  const inCombatNpcs = allEntries.filter((e) => !e.isAssigned && e.inCombat);

  const allRolls = state.rollHistory || [];
  const filteredRolls = allRolls.filter((r) => {
    if (rollFilter === 'stats') return r.type === 'stat';
    if (rollFilter === 'initiative') return r.type === 'initiative';
    if (rollFilter === 'crits') return r.outcomeType === 'crit-fail' || r.outcomeType === 'crit-success' || r.roll === 1 || r.roll === 100;
    return true;
  });

  if (rollHistorySortState?.colKey) {
    filteredRolls.sort((a, b) => {
      let valA, valB;
      if (rollHistorySortState.colKey === 'time') {
        valA = a.timestamp || 0;
        valB = b.timestamp || 0;
      } else if (rollHistorySortState.colKey === 'charName') {
        valA = `${a.charName || ''} ${a.playerName || ''}`;
        valB = `${b.charName || ''} ${b.playerName || ''}`;
      } else if (rollHistorySortState.colKey === 'stat') {
        valA = a.statName || a.label || '';
        valB = b.statName || b.label || '';
      } else if (rollHistorySortState.colKey === 'formula') {
        valA = a.detail || String(a.roll || '');
        valB = b.detail || String(b.roll || '');
      } else if (rollHistorySortState.colKey === 'outcome') {
        valA = a.outcomeLabel || a.total || a.roll || '';
        valB = b.outcomeLabel || b.total || b.roll || '';
      }
      return compareValues(valA, valB, rollHistorySortState.direction);
    });
  }

  const renderIniTh = (colKey, label, style = '', align = 'left') => {
    const isSorted = iniSortState && iniSortState.colKey === colKey;
    const sortDir = isSorted ? iniSortState.direction : null;
    const sortClass = isSorted ? ` sort-active sort-${sortDir}` : '';
    const sortIcon = isSorted
      ? (sortDir === 'asc' ? '<span class="sort-icon sort-asc" title="Sorted ascending">▲</span>' : '<span class="sort-icon sort-desc" title="Sorted descending">▼</span>')
      : '<span class="sort-icon sort-none" title="Click to sort">⇅</span>';
    return `<th class="sortable-header${sortClass}" data-sort-ini-col="${colKey}" style="${style} text-align: ${align}; cursor: pointer;" title="Click to sort by ${esc(label)}"><span class="th-content" style="display: flex; align-items: center; justify-content: ${align === 'center' ? 'center' : (align === 'right' ? 'flex-end' : 'space-between')}; gap: 4px;">${esc(label)}${sortIcon}</span></th>`;
  };

  const renderRollHistoryTh = (colKey, label, style = '', align = 'left') => {
    const isSorted = rollHistorySortState && rollHistorySortState.colKey === colKey;
    const sortDir = isSorted ? rollHistorySortState.direction : null;
    const sortClass = isSorted ? ` sort-active sort-${sortDir}` : '';
    const sortIcon = isSorted
      ? (sortDir === 'asc' ? '<span class="sort-icon sort-asc" title="Sorted ascending">▲</span>' : '<span class="sort-icon sort-desc" title="Sorted descending">▼</span>')
      : '<span class="sort-icon sort-none" title="Click to sort">⇅</span>';
    return `<th class="sortable-header${sortClass}" data-sort-roll-col="${colKey}" style="${style} text-align: ${align}; cursor: pointer;" title="Click to sort by ${esc(label)}"><span class="th-content" style="display: flex; align-items: center; justify-content: ${align === 'center' ? 'center' : (align === 'right' ? 'flex-end' : 'space-between')}; gap: 4px;">${esc(label)}${sortIcon}</span></th>`;
  };

  return `<div class="roll-tracker-layout">
    ${rollResultBannerHtml()}

    <!-- Section 1: Initiative Tracker -->
    <div class="tracker-card">
      <div class="tracker-card-header">
        <div class="tracker-title-wrap">
          <h2 class="tracker-card-title">⚔️ Ordre d'Initiative &amp; Tableau de Bataille</h2>
          <span class="tracker-count-badge">${inCombatRolled.length}/${inCombatEntries.length} Combattants Prêts &bull; ${inCombatNpcs.length} PNJs Actifs</span>
        </div>
        <div class="tracker-btn-group">
          <button type="button" class="tracker-btn tracker-btn-primary" id="roll-unassigned-ini-btn" title="Lancer l'Initiative du 1er Tour pour tous les PNJs en combat">🎲 Lancer PNJs (1er Tour)</button>
          <button type="button" class="tracker-btn tracker-btn-primary" id="roll-unassigned-next-ini-btn" title="Lancer l'Initiative des Tours Suivants pour tous les PNJs en combat">🎲 Lancer PNJs (Tours Suiv.)</button>
          <button type="button" class="tracker-btn" id="all-npcs-enter-combat-btn" title="Engager tous les PNJs dans le combat">⚔️ Tous en Combat</button>
          <button type="button" class="tracker-btn" id="all-npcs-leave-combat-btn" title="Désengager tous les PNJs du combat">🚪 Sortir tous les PNJs</button>
          <button type="button" class="tracker-btn tracker-btn-danger" id="clear-initiative-btn" title="Réinitialiser tous les scores d'initiative">🗑️ Réinitialiser</button>
        </div>
      </div>
      <div class="tracker-table-wrap">
        ${sortedIniList.length === 0 ? `
          <div class="tracker-empty-state">Aucun personnage dans le registre. Créez des dossiers de personnages pour suivre leur initiative.</div>
        ` : `
          <table class="tracker-table">
            <thead>
              <tr>
                ${renderIniTh('order', 'Rang', 'width: 60px;', 'center')}
                ${renderIniTh('charName', 'Personnage')}
                ${renderIniTh('status', 'Statut / Attribution')}
                ${renderIniTh('mods', 'Modificateurs d\'Ini')}
                ${renderIniTh('result', 'Score Obtenu')}
                <th style="text-align: right;">Actions</th>
              </tr>
            </thead>
            <tbody>
              ${sortedIniList.map((item, idx) => {
                const isLeader = item.inCombat && item.hasRolled && idx === 0;
                const rankText = (!item.inCombat) ? '—' : (item.hasRolled ? `${idx + 1}` : '-');
                return `<tr class="${isLeader ? 'row-leader' : ''} ${!item.inCombat ? 'row-out-of-combat' : ''}">
                  <td style="text-align: center;">
                    <span class="ini-rank-badge ${!item.inCombat ? 'unrolled' : (item.hasRolled ? (isLeader ? 'leader' : 'active') : 'unrolled')}">${rankText}</span>
                  </td>
                  <td>
                    <span class="tracker-char-name">${esc(item.charName)}</span>
                  </td>
                  <td>
                    <div style="display: flex; gap: 4px; align-items: center; flex-wrap: wrap;">
                      <span class="tracker-tag ${item.isAssigned ? 'tag-player' : 'tag-npc'}">
                        ${item.isAssigned ? `👤 ${esc(item.ownerName)}` : '🤖 PNJ'}
                      </span>
                      ${!item.isAssigned ? `
                        <button type="button" class="tracker-tag ${item.inCombat ? 'tag-in-combat' : 'tag-out-combat'}" data-ini-toggle-combat="${esc(item.characterId)}" style="cursor: pointer;" title="Basculer l'état de combat (${item.inCombat ? 'En Combat' : 'Hors Combat'})">
                          ${item.inCombat ? '⚔️ En Combat' : '💤 Hors Combat'}
                        </button>
                      ` : ''}
                    </div>
                  </td>
                  <td>
                    <span class="tracker-mod-tag" title="Bonus 1er Tour (Intuition / 10)">1er: <strong>+${item.firstRoundBonus}</strong></span>
                    <span class="tracker-mod-tag" title="Bonus Tours Suivants (Vitesse / 10)">Suiv: <strong>+${item.nextRoundsBonus}</strong></span>
                  </td>
                  <td>
                    ${!item.inCombat ? `
                      <span class="ini-unrolled-note out-of-combat-note">Hors combat (ignoré lors des lancers groupés)</span>
                    ` : item.hasRolled ? `
                      <div class="ini-score-box">
                        <span class="ini-score-number">${item.total}</span>
                        <span class="ini-score-detail">(1D12: ${item.d12} ${item.bonus >= 0 ? `+ ${item.bonus}` : `- ${Math.abs(item.bonus)}`}) &bull; <em>${esc(item.label || '1er tour')}</em></span>
                      </div>
                    ` : `
                      <span class="ini-unrolled-note">En attente de jet...</span>
                    `}
                  </td>
                  <td style="text-align: right;">
                    <div class="tracker-btn-group" style="justify-content: flex-end;">
                      ${!item.isAssigned ? `
                        <button type="button" class="tracker-btn-mini combat-toggle-btn ${item.inCombat ? 'combat-leave-btn' : 'combat-enter-btn'}" data-ini-toggle-combat="${esc(item.characterId)}" title="${item.inCombat ? 'Quitter le combat' : 'Entrer en combat'}">${item.inCombat ? 'Quitter' : '⚔️ Entrer'}</button>
                      ` : ''}
                      <button type="button" class="tracker-btn-mini" data-ini-roll-char="${esc(item.characterId)}" data-ini-label="1er tour" data-ini-bonus="${item.firstRoundBonus}" title="Lancer 1er Tour: 1D12 + ${item.firstRoundBonus}">Jet 1er</button>
                      <button type="button" class="tracker-btn-mini" data-ini-roll-char="${esc(item.characterId)}" data-ini-label="Tours suivants" data-ini-bonus="${item.nextRoundsBonus}" title="Lancer Tours Suivants: 1D12 + ${item.nextRoundsBonus}">Jet Suiv</button>
                      <button type="button" class="tracker-btn-mini" data-ini-set-score="${esc(item.characterId)}" data-char-name="${esc(item.charName)}" title="Définir manuellement le score d'initiative">Fixer</button>
                      ${item.hasRolled ? `<button type="button" class="tracker-btn-mini remove-btn" data-ini-clear-char="${esc(item.characterId)}" title="Effacer l'initiative de ce personnage">&times;</button>` : ''}
                    </div>
                  </td>
                </tr>`;
              }).join('')}
            </tbody>
          </table>
        `}
      </div>
    </div>

    <!-- Section 2: All Rolls History Tracker -->
    <div class="tracker-card">
      <div class="tracker-card-header">
        <div class="tracker-title-wrap">
          <h2 class="tracker-card-title">📜 Registre &amp; Historique des Jets</h2>
          <span class="tracker-count-badge">${allRolls.length} Enregistrés</span>
          <div class="tracker-filter-pills">
            <button type="button" class="tracker-filter-btn ${rollFilter === 'all' ? 'active' : ''}" data-roll-filter="all">Tous (${allRolls.length})</button>
            <button type="button" class="tracker-filter-btn ${rollFilter === 'stats' ? 'active' : ''}" data-roll-filter="stats">Stats D100</button>
            <button type="button" class="tracker-filter-btn ${rollFilter === 'initiative' ? 'active' : ''}" data-roll-filter="initiative">Initiative D12</button>
            <button type="button" class="tracker-filter-btn ${rollFilter === 'crits' ? 'active' : ''}" data-roll-filter="crits">Critiques (1/100)</button>
          </div>
        </div>
        <div class="tracker-btn-group">
          <button type="button" class="tracker-btn tracker-btn-danger" id="clear-rolls-btn" title="Effacer tout l'historique des jets">🗑️ Effacer l'Historique</button>
        </div>
      </div>
      <div class="tracker-table-wrap roll-history-scroll-wrap">
        ${filteredRolls.length === 0 ? `
          <div class="tracker-empty-state">${allRolls.length === 0 ? 'Aucun jet enregistré pour le moment. Les jets de statistiques, d\'initiative et de dés apparaîtront ici en direct.' : 'Aucun jet ne correspond au filtre sélectionné.'}</div>
        ` : `
          <table class="tracker-table">
            <thead>
              <tr>
                ${renderRollHistoryTh('time', 'Heure', 'width: 85px;')}
                ${renderRollHistoryTh('charName', 'Personnage / Joueur')}
                ${renderRollHistoryTh('stat', 'Jet / Statistique')}
                ${renderRollHistoryTh('formula', 'Formule &amp; Détails')}
                ${renderRollHistoryTh('outcome', 'Résultat', '', 'right')}
              </tr>
            </thead>
            <tbody>
              ${filteredRolls.map((roll) => {
                const timeStr = roll.timestamp ? new Date(roll.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '-';
                let outcomeClass = 'outcome-white';
                if (roll.outcomeType === 'crit-fail' || roll.outcomeType === 'crit-success') outcomeClass = 'outcome-crit';
                else if (roll.outcomeType === 'red') outcomeClass = 'outcome-red';
                else if (roll.outcomeType === 'yellow') outcomeClass = 'outcome-yellow';
                else if (roll.outcomeType === 'green' || roll.outcomeType === 'initiative') outcomeClass = 'outcome-green';

                let badgeText = roll.outcomeLabel || 'Jet';
                if (roll.outcomeType === 'crit-fail') badgeText = '💥 ÉCHEC CRITIQUE (1)';
                if (roll.outcomeType === 'crit-success') badgeText = '🌟 SUCCÈS CRITIQUE (100)';

                return `<tr>
                  <td class="log-cell-time">${timeStr}</td>
                  <td>
                    <div class="log-cell-char">
                      <strong class="tracker-char-name">${esc(roll.charName || 'Personnage')}</strong>
                      <span class="log-player-sub">${esc(roll.playerName || 'Joueur')}</span>
                    </div>
                  </td>
                  <td class="log-cell-stat">
                    ${esc(roll.statName || 'Jet')}
                  </td>
                  <td class="log-cell-detail">
                    <code>${esc(roll.detail || `Jet: ${roll.roll}`)}</code>
                  </td>
                  <td style="text-align: right;">
                    <span class="roll-log-badge ${outcomeClass}">${esc(badgeText)}</span>
                  </td>
                </tr>`;
              }).join('')}
            </tbody>
          </table>
        `}
      </div>
    </div>
  </div>`;
}

function tablePage(name, character) {
  const headers = tables[name];
  character.data.tables ??= {};
  const storedRows = character.data.tables[name];
  let rows;
  if (name === 'Spell' && (!storedRows || (Array.isArray(storedRows) && storedRows.length === 0))) {
    rows = [[
      'Counter Spell',
      '2',
      'Normal',
      '10',
      '2 x Spirit',
      'Counter Spell est un sort de défense universel contre les éléments matériels de Boréalis.',
      'Sceaux 1 - Rassemble la mana vers la main\nSceaux 2 - En position compresser la mana pour amortir le sort',
      'Fail',
      '(Fgt/10)D6 + (MP/4) Vs Energy',
      '(Fgt/10)D6 + ((MP/4)*1.25) Vs Energy',
      '(Fgt/10)D6 + ((MP/4)*1.5) Vs Energy',
      '(Fgt/10)D6 + ((MP/4)*2) Vs Energy',
      '(Fgt/10)D6 + ((MP/4)*3) Vs Energy'
    ]];
    character.data.tables.Spell = rows;
  } else if (name === 'Skills' && isSkillsEmpty(storedRows)) {
    rows = DEFAULT_SKILLS_ROWS.map((row) => [...row]);
    character.data.tables.Skills = rows;
  } else {
    rows = Array.isArray(storedRows)
      ? storedRows
      : storedRows && typeof storedRows === 'object'
        ? Object.keys(storedRows).sort((a, b) => Number(a) - Number(b)).map((key) => storedRows[key])
        : Array.from({ length: ['Note du joueur', 'DM note'].includes(name) ? 1 : DEFAULT_TABLE_ROWS }, () => ({}));
  }
  const isActionTypes = name === 'Action Types';
  if (isActionTypes) rows = ACTION_TYPES_ROWS;
  if (!isActionTypes) {
    character.data.tables[name] = rows;
  }
  if (name === 'Specialisations') {
    rows.forEach((row) => {
      row[1] ||= 'Unspecialised';
      row[2] ||= '0';
      row[3] ||= '0';
      row[5] ||= '0';
      if (row[1] === 'Unspecialised') row[4] = [];
    });
    if (!character.data.tables[name]) character.data.tables[name] = rows;
  }
  if (name === 'Armor') {
    rows.forEach((row) => {
      if (row && !row._v2) {
        if (row[5] === undefined && (row[4] === '10' || row[4] === '20' || row[4] === '30' || row[4] === '40' || row[4] === '50' || row[4] === '75' || row[4] === '100' || (row[2] !== undefined && !['10', '20', '30', '40', '50', '75', '100'].includes(row[2]) && row[4] !== undefined))) {
          const oldName = row[0] || '';
          const oldBaseArmor = row[1] || '';
          const oldSlots = row[2] || '';
          const oldRunes = row[3] || '';
          const oldQuality = row[4] || '';
          row[0] = oldName;
          row[1] = oldBaseArmor;
          row[2] = oldQuality;
          row[3] = oldSlots;
          row[4] = Array.isArray(oldRunes) ? oldRunes : (oldRunes ? [oldRunes] : []);
          row[5] = '';
        }
        row._v2 = true;
      }
      if (row && !row._v3) {
        if (row[2] !== undefined || row[3] !== undefined || row[4] !== undefined || row[5] !== undefined) {
          const oldName = row[0] || '';
          const oldBaseArmor = row[1] || '';
          const oldQuality = row[2] || '';
          const oldSlots = row[3] || '0';
          const oldRunes = row[4] || [];
          const oldDesc = row[5] || '';
          row[0] = oldName;
          row[1] = oldBaseArmor;
          row[2] = '';
          row[3] = oldQuality;
          row[4] = oldSlots;
          row[5] = Array.isArray(oldRunes) ? oldRunes : (oldRunes ? [oldRunes] : []);
          row[6] = oldDesc;
        }
        row._v3 = true;
      }
      const qualityVal = parseInt(row[3], 10) || 0;
      row[4] = String(Math.max(0, Math.floor(qualityVal / 10)));
      if (!Array.isArray(row[5])) {
        row[5] = typeof row[5] === 'string' && row[5] ? [row[5]] : [];
      }
    });
    if (!character.data.tables[name]) character.data.tables[name] = rows;
  }
  if (name === 'Inventory') {
    rows.forEach((row) => {
      if (row && !row._v2) {
        if (row[0] !== undefined || row[1] !== undefined) {
          const oldObject = row[0] || '';
          const oldQte = row[1] || '';
          row[0] = oldQte;
          row[1] = oldObject;
        }
        row._v2 = true;
      }
    });
    if (!character.data.tables[name]) character.data.tables[name] = rows;
  }
  if (name === 'Relations') {
    rows.forEach((row) => {
      if (row && !row._v2) {
        if (row[3] !== undefined || row[4] !== undefined) {
          const oldName = row[0] || '';
          const oldLink = row[1] || '';
          const oldRelType = row[2] || '';
          row[0] = oldName;
          row[1] = '';
          row[2] = '';
          row[3] = '';
          row[4] = oldLink;
          row[5] = oldRelType;
          row[6] = '';
        }
        row._v2 = true;
      }
    });
    if (!character.data.tables[name]) character.data.tables[name] = rows;
  }
  const weaponStatOptions = ['Fighting', 'Strength', 'Agility', 'Endurance', 'Speed', 'Intelligence', 'Wisdom', 'Intuition', 'Psyche'];
  const weaponDamageBonusOptions = [...weaponStatOptions, 'Quality'];
  const specialisationLevelOptions = ['Unspecialised', 'Novice', 'Apprentice', 'Adept', 'Expert', 'Master'];
  const skillTypeOptions = ['Combat', 'Hors-Combat', 'Passive', 'Defense'];
  const skillStatOptions = ['Fighting', 'Strength', 'Agility', 'Endurance', 'Speed', 'Intelligence', 'Wisdom', 'Intuition', 'Psyche', 'Depend'];
  const actionTypeOptions = ['Normal', 'Free'];
  const storedSpecialisationRows = character.data.tables.Specialisations;
  const specialisationRows = Array.isArray(storedSpecialisationRows)
    ? storedSpecialisationRows
    : storedSpecialisationRows && typeof storedSpecialisationRows === 'object'
      ? Object.keys(storedSpecialisationRows).sort((a, b) => Number(a) - Number(b)).map((key) => storedSpecialisationRows[key])
      : [];
  const specialisationNames = specialisationRows
    .map((row) => Array.isArray(row) ? row[0] : row?.[0] || row?.name || '')
    .map((name) => String(name).trim())
    .filter(Boolean)
    .filter((name, index, names) => names.indexOf(name) === index);
  const displayColumns = name === 'Specialisations'
    ? [0, 1, 5, 2, 3, 4]
    : name === 'Spell'
      ? [0, 13, ...headers.map((_, index) => index).filter((index) => index !== 0 && index !== 13)]
      : headers.map((_, index) => index);
  const canCopyPasteRows = name === 'Skills' || name === 'Spell';
  const canDeleteRows = ['Skills', 'Spell', 'Specialisations', 'Weapons', 'Armor', 'Inventory', 'Relations', 'Monture', 'Note du joueur', 'DM note', 'Unique Power'].includes(name);

  const tableClass = name === 'Action Types'
    ? ' sheet-table-action-types'
    : name === 'Skills'
      ? ' sheet-table-skills'
      : name === 'Spell'
        ? ' sheet-table-spell'
        : name === 'Specialisations'
          ? ' sheet-table-specialisations'
          : name === 'Weapons'
            ? ' sheet-table-weapons'
            : name === 'Armor'
              ? ' sheet-table-armor'
              : name === 'Inventory'
                ? ' sheet-table-inventory'
                : name === 'Relations'
                  ? ' sheet-table-relations'
                  : '';
  const savedWidths = getPlayerColumnWidths(name);
  const currentSort = tableSortState[name];
  const headersHtml = displayColumns.map((columnIndex) => {
    const header = headers[columnIndex];
    const savedW = savedWidths[header];
    const widthStyle = savedW ? ` style="width: ${savedW}px; min-width: ${savedW}px;"` : '';
    const isSorted = currentSort && currentSort.colIndex === columnIndex;
    const sortDir = isSorted ? currentSort.direction : null;
    const sortClass = isSorted ? ` sort-active sort-${sortDir}` : '';
    const sortIcon = isSorted
      ? (sortDir === 'asc' ? '<span class="sort-icon sort-asc" title="Sorted ascending">▲</span>' : '<span class="sort-icon sort-desc" title="Sorted descending">▼</span>')
      : '<span class="sort-icon sort-none" title="Click to sort">⇅</span>';
    return `<th${widthStyle} class="sortable-header${sortClass}" data-sort-table="${esc(name)}" data-col-index="${columnIndex}" data-col-name="${esc(header)}" title="Click to sort by ${esc(header)}"><span class="th-content">${esc(header)}${sortIcon}</span><div class="col-resize-handle" data-col-resize="${esc(header)}" data-table-name="${esc(name)}" title="Drag to resize column (Double-click to reset)"></div></th>`;
  }).join('');
  const actionsTh = canDeleteRows ? (() => {
    const savedActionW = savedWidths['Actions'];
    const widthStyle = savedActionW ? ` style="width: ${savedActionW}px; min-width: ${savedActionW}px;"` : '';
    return `<th class="row-actions"${widthStyle} data-col-name="Actions"><span class="th-content">Actions</span><div class="col-resize-handle" data-col-resize="Actions" data-table-name="${esc(name)}" title="Drag to resize column (Double-click to reset)"></div></th>`;
  })() : '';
  const actionsThBeforeData = canCopyPasteRows ? actionsTh : '';
  const actionsThAfterData = canCopyPasteRows ? '' : actionsTh;
  const tableFormulaVariables = name === 'Skills' || name === 'Spell'
    ? getCustomRollVariableMap(character)
    : null;

  return `<section><h2 class="section-title">${esc(name)}</h2><div class="table-wrap"><table class="sheet-table${tableClass}"><thead><tr>${actionsThBeforeData}${headersHtml}${actionsThAfterData}</tr></thead><tbody>${rows.map((row, rowIndex) => {
    const skillType = String(Array.isArray(row) ? row[1] : (row?.['Skill Type'] ?? row?.[1] ?? '')).trim().toLowerCase();
    const skillTypeClass = name === 'Skills'
      ? (skillType === 'hors-combat' ? 'skill-type-hors-combat' : skillType === 'combat' ? 'skill-type-combat' : skillType === 'passive' ? 'skill-type-passive' : skillType === 'defense' ? 'skill-type-defense' : '')
      : '';
    const rowFormulaVariables = tableFormulaVariables && name === 'Skills'
      ? { ...tableFormulaVariables, focus_cost: getSkillFocusCostValue(character, rowIndex) }
      : tableFormulaVariables;
    const rowActionsHtml = canDeleteRows
      ? `<td class="row-actions">${canCopyPasteRows ? '<div class="row-action-stack">' : ''}<button type="button" class="delete-row" data-delete-row="${esc(name)}" data-row-index="${rowIndex}" title="Delete this row">Delete</button>${canCopyPasteRows ? `
          <button type="button" class="row-clipboard-button" data-copy-table-row="${esc(name)}" data-row-index="${rowIndex}" title="Copy complete row">Copy</button>
          <button type="button" class="row-clipboard-button" data-paste-table-row="${esc(name)}" data-row-index="${rowIndex}" title="Paste clipboard contents into this row"${canEditCurrent() ? '' : ' disabled'}>Paste</button></div>` : ''}</td>`
      : '';
    const rowActionsBeforeData = canCopyPasteRows ? rowActionsHtml : '';
    const rowActionsAfterData = canCopyPasteRows ? '' : rowActionsHtml;
    return `<tr${skillTypeClass ? ` class="${skillTypeClass}"` : ''}>${rowActionsBeforeData}${displayColumns.map((columnIndex) => {
    const header = headers[columnIndex];
    const sourceColumnIndex = name === 'Weapons' ? WEAPON_STORAGE_COLUMNS[columnIndex] : columnIndex;
    const specialisationDefault = name === 'Specialisations' && sourceColumnIndex === 1 ? 'Unspecialised' : (name === 'Specialisations' && [2, 3, 5].includes(sourceColumnIndex) ? '0' : '');
    const defaultValue = name === 'Spell' && header === 'Roll Stat' ? 'Intelligence' : (name === 'Weapons' && header === 'Touch CS' ? '0' : specialisationDefault);
    const val = row[sourceColumnIndex] || (name === 'Weapons' && header === 'Critical Multiplier' ? '1.5' : defaultValue);
    const path = `tables.${name}.${rowIndex}.${sourceColumnIndex}`;
    if (name === 'Skills' && header === 'Skill Type') {
      return `<td>${editableSelect(path, val, skillTypeOptions, 'cell-input cell-select')}</td>`;
    }
    if (name === 'Skills' && header === 'Stat') {
      return `<td>${editableSelect(path, val, skillStatOptions, 'cell-input cell-select')}</td>`;
    }
    if (name === 'Skills' && header === 'CS Level') {
      return `<td>${editableInteger(path, val)}</td>`;
    }
    if (name === 'Skills' && header === 'Focus Cost') {
      const currentFocusCost = String(val ?? '');
      const focusCostOptions = getSkillFocusCostOptions();
      const optionHtml = focusCostOptions.map((option) => {
        const value = option === '--' ? '' : option;
        const label = option;
        return `<option value="${esc(value)}" ${currentFocusCost === value ? 'selected' : ''}>${esc(label)}</option>`;
      }).join('');
      const isLegacyValue = currentFocusCost && !focusCostOptions.includes(currentFocusCost);
      return `<td><select class="cell-input cell-select" data-path="${path}">${optionHtml}${isLegacyValue ? `<option value="${esc(currentFocusCost)}" selected>${esc(currentFocusCost)} (legacy)</option>` : ''}</select></td>`;
    }
    if (name === 'Skills' && header === 'Action Type') {
      return `<td>${editableSelect(path, val, actionTypeOptions, 'cell-input cell-select')}</td>`;
    }
    if (name === 'Spell' && (header === 'Scell Value' || header === 'Mana Cost')) {
      return `<td>${editableInteger(path, val)}</td>`;
    }
    if (name === 'Spell' && header === 'Action Type') {
      return `<td>${editableSelect(path, val, actionTypeOptions, 'cell-input cell-select')}</td>`;
    }
    if (name === 'Spell' && header === 'Roll Stat') {
      return `<td>${editableSelect(path, val, stats, 'cell-input cell-select')}</td>`;
    }
    if ((name === 'Skills' && header === 'Specialisation') || (name === 'Spell' && header === 'Specialisation')) {
      const specialisationOptions = name === 'Skills'
        ? [...specialisationNames, 'Selected Weapon'].filter((option, index, options) => options.indexOf(option) === index)
        : specialisationNames;
      return `<td>${editableSelect(path, val, specialisationOptions, 'cell-input cell-select')}</td>`;
    }
    if (name === 'Weapons' && header === 'Touch Stat') {
      return `<td>${editableSelect(path, val, weaponStatOptions, 'cell-input cell-select')}</td>`;
    }
    if (name === 'Weapons' && header === 'Damage Bonus Stat') {
      return `<td>${editableSelect(path, val, weaponDamageBonusOptions, 'cell-input cell-select')}</td>`;
    }
    if (name === 'Weapons' && header === 'Specialisation') {
      return `<td>${editableSelect(path, val, specialisationNames, 'cell-input cell-select')}</td>`;
    }
    if (name === 'Weapons' && header === 'Touch Bonus') {
      return `<td>${editableInteger(path, val)}</td>`;
    }
    if (name === 'Weapons' && header === 'Touch CS') {
      return `<td>${editableInteger(path, val)}</td>`;
    }
    if (name === 'Weapons' && header === 'Potential Bonus') {
      return `<td>${editableInteger(path, val)}</td>`;
    }
    if (name === 'Weapons' && header === 'Critical Multiplier') {
      return `<td>${editableDecimal(path, val, 'cell-input', 'min="0.01"')}</td>`;
    }
    if (name === 'Weapons' && ['Two handed?', 'Free Block', 'Combo'].includes(header)) {
      return `<td>${editableCheckbox(path, val, header)}</td>`;
    }
    if (name === 'Armor' && (header === 'Physical Protection' || header === 'Energy Protection')) {
      return `<td>${editableInteger(path, val)}</td>`;
    }
    if (name === 'Armor' && header === 'Quality') {
      return `<td>${editableInteger(path, val, 'cell-input', `data-armor-quality="${rowIndex}" min="0"`)}</td>`;
    }
    if (name === 'Armor' && (header === 'Rune Slots' || header === 'Runes Slots')) {
      const calculatedSlots = Math.max(0, Math.floor((parseInt(row[3], 10) || 0) / 10));
      return `<td><span class="cell-readonly" data-armor-runes-slots-display="${rowIndex}">${calculatedSlots}</span></td>`;
    }
    if (name === 'Armor' && header === 'Runes') {
      const calculatedSlots = Math.max(0, Math.floor((parseInt(row[3], 10) || 0) / 10));
      return `<td>${armorRunesInputs(path, val, calculatedSlots, rowIndex)}</td>`;
    }
    if (name === 'Inventory' && header === 'Qte') {
      return `<td>${editableInteger(path, val)}</td>`;
    }
    if (name === 'Relations' && header === 'Age') {
      return `<td>${editableInteger(path, val)}</td>`;
    }
    if (name === 'Specialisations' && header === 'Actual LVL') {
      return `<td>${editableSelect(path, val, specialisationLevelOptions, 'cell-input cell-select', `data-specialisation-level="${esc(path)}"`)}</td>`;
    }
    if (name === 'Specialisations' && header === 'Special Effect') {
      return `<td>${specialisationEffectInputs(path, val, row[1])}</td>`;
    }
    if (name === 'Specialisations' && ['Ini Bonus', 'Touch Bonus', 'Potential Bonus'].includes(header)) {
      return `<td>${readOnlyCell(val)}</td>`;
    }
    if ((name === 'Skills' || name === 'Spell') && ['White', 'Green', 'Yellow', 'Red', 'Natural Red', 'Critical Red'].includes(header)) {
      return `<td>${formulaCellHtml(path, val, character, rowFormulaVariables)}</td>`;
    }
    if (isActionTypes) return `<td><span class="cell-readonly action-type-cell">${esc(val)}</span></td>`;
    return `<td>${editable(path, val, 'cell-input')}</td>`;
  }).join('')}${rowActionsAfterData}</tr>`;
  }).join('')}</tbody></table></div>${isActionTypes ? '' : `<button class="add-row" data-add-row="${esc(name)}">+ Add row</button>`}</section>`;
}

function getCurrencyTotalInBoreals(currency = {}) {
  const amount = (value) => {
    const parsed = Number.parseInt(value, 10);
    return Number.isFinite(parsed) ? parsed : 0;
  };
  return amount(currency.boreal) + amount(currency.fleuron) * 100 + amount(currency.fleuronRoyal) * 10000;
}

function formatCurrencyAmount(amount, fractionDigits = 0) {
  return new Intl.NumberFormat('fr-FR', {
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits
  }).format(amount);
}

function getFormattedCurrencyAmounts(currency) {
  const totalBoreals = getCurrencyTotalInBoreals(currency);
  return {
    boreal: `${formatCurrencyAmount(totalBoreals)} β`,
    fleuron: `${formatCurrencyAmount(totalBoreals / 100, 2)} ƒ`,
    fleuronRoyal: `${formatCurrencyAmount(totalBoreals / 10000, 2)} ℱℛ`
  };
}

function currencyPage(character) {
  const currency = character.data.currency || {};
  const amounts = getFormattedCurrencyAmounts(currency);
  const entries = [
    { key: 'boreal', name: 'Boréal', symbol: 'β', className: 'boreal' },
    { key: 'fleuron', name: 'Fleuron', symbol: 'ƒ', className: 'fleuron' },
    { key: 'fleuronRoyal', name: 'Fleuron Royal', symbol: 'ℱℛ', className: 'fleuron-royal' }
  ];

  return `<section class="currency-converter">
    <h2 class="section-title">Currency</h2>
    <div class="currency-entry-grid">
      ${entries.map(({ key, name, symbol, className }) => `<label class="currency-entry currency-${className}">
        <span class="currency-entry-name">${name}</span>
        <span class="currency-input-wrap">
          <input type="number" min="0" step="1" inputmode="numeric" data-path="currency.${key}" data-integer="true" value="${esc(currency[key] ?? '0')}" aria-label="${name} amount" />
          <span class="currency-symbol" aria-hidden="true">${symbol}</span>
        </span>
      </label>`).join('')}
    </div>
    <h3 class="currency-results-title">Valeur Converti</h3>
    <div class="currency-results">
      ${entries.map(({ key, name, className }) => `<div class="currency-result currency-${className}">
        <span class="currency-result-name">${name}</span>
        <output class="currency-result-value" data-currency-result="${key}">${amounts[key]}</output>
      </div>`).join('')}
    </div>
  </section>`;
}

function updateCurrencyConversion() {
  const currency = currentCharacter()?.data.currency || {};
  const amounts = getFormattedCurrencyAmounts(currency);
  Object.entries(amounts).forEach(([key, amount]) => {
    const output = app.querySelector(`[data-currency-result="${key}"]`);
    if (output) output.textContent = amount;
  });
}

function customRollPage(character) {
  const customRolls = Array.isArray(character?.data?.customRolls) ? character.data.customRolls : [];
  const variables = getCustomRollVariableMap(character);

  return `<section class="custom-roll-section">
    ${rollResultBannerHtml()}
    <div class="custom-roll-toolbar">
      <div class="custom-roll-intro">Create reusable rolls with formulas such as <code>(Fighting / 10)D6 + Strength</code>. Type a variable name in a formula to see matching suggestions.</div>
    </div>
    ${customRolls.map((roll, index) => {
      const name = String(roll?.name ?? '');
      const formula = String(roll?.formula ?? '');
      const formulaPath = `customRolls.${index}.formula`;
      return `<div class="custom-roll-card">
        <label class="custom-roll-name-label">Roll name
          <input class="cell-input custom-roll-name" type="text" data-path="customRolls.${index}.name" value="${esc(name)}" placeholder="e.g. Fireball" />
        </label>
        <label class="custom-roll-formula-label">Formula
          ${formulaCellHtml(formulaPath, formula, character, variables)}
        </label>
        <div class="custom-roll-actions">
          <button type="button" class="toolbar-button custom-roll-button" data-custom-roll="${index}">Roll</button>
          <button type="button" class="toolbar-button danger" data-delete-custom-roll="${index}" aria-label="Delete ${esc(name || `custom roll ${index + 1}`)}">Delete</button>
        </div>
        <div class="custom-roll-error" role="status" aria-live="polite"></div>
      </div>`;
    }).join('')}
    <button type="button" class="add-row" id="add-custom-roll">+ Add custom roll</button>
  </section>`;
}

function updateFormulaAutocomplete(input) {
  const dropdown = input.closest('.formula-cell')?.querySelector('.formula-autocomplete');
  if (!dropdown) return;

  const cursor = input.selectionStart ?? input.value.length;
  const beforeCursor = input.value.slice(0, cursor);
  const lastOperator = Math.max(
    beforeCursor.lastIndexOf('+'),
    beforeCursor.lastIndexOf('-'),
    beforeCursor.lastIndexOf('*'),
    beforeCursor.lastIndexOf('/'),
    beforeCursor.lastIndexOf('('),
    beforeCursor.lastIndexOf(')'),
    beforeCursor.lastIndexOf(',')
  );
  let tokenStart = lastOperator + 1;
  while (/\s/.test(beforeCursor[tokenStart] || '') && tokenStart < cursor) tokenStart++;
  const token = beforeCursor.slice(tokenStart).trimStart();
  if (!token) {
    dropdown.replaceChildren();
    dropdown.classList.remove('is-open');
    return;
  }

  const variables = getFormulaVariableMapForPath(currentCharacter(), input.dataset.path || '');
  const matches = Object.entries(variables)
    .filter(([name, value]) =>
      !name.startsWith('_') &&
      (typeof value === 'number' || typeof value === 'string') &&
      name.toLowerCase().startsWith(token.toLowerCase()) &&
      name.toLowerCase() !== token.toLowerCase()
    )
    .sort(([nameA], [nameB]) => nameA.localeCompare(nameB, undefined, { sensitivity: 'base' }))
    .slice(0, 8);
  if (!matches.length) {
    dropdown.replaceChildren();
    dropdown.classList.remove('is-open');
    return;
  }

  dropdown.innerHTML = matches.map(([name, value], index) => `
    <button type="button" role="option" aria-selected="${index === 0}" class="custom-roll-suggestion${index === 0 ? ' is-active' : ''}" data-suggestion-index="${index}">
      <code>${esc(name)}</code><small>${esc(value)}</small>
    </button>
  `).join('');
  dropdown.dataset.tokenStart = String(tokenStart);
  dropdown.dataset.tokenEnd = String(cursor);
  dropdown.dataset.activeIndex = '0';
  dropdown.classList.add('is-open');

  dropdown.querySelectorAll('.custom-roll-suggestion').forEach((suggestion, index) => {
    suggestion.addEventListener('mousedown', (event) => event.preventDefault());
    suggestion.addEventListener('click', () => {
      const variableName = matches[index][0];
      const start = Number(dropdown.dataset.tokenStart);
      const end = Number(dropdown.dataset.tokenEnd);
      const nextValue = `${input.value.slice(0, start)}${variableName}${input.value.slice(end)}`;
      input.value = nextValue;
      setPath(input.dataset.path, nextValue);
      const character = currentCharacter();
      const result = input.closest('.formula-cell')?.querySelector('.formula-result-text');
      if (result) {
        result.textContent = translateFormula(nextValue, getCustomRollVariableMap(character)) || nextValue;
        result.classList.remove('formula-result-empty');
      }
      const nextCursor = start + variableName.length;
      input.focus();
      input.setSelectionRange(nextCursor, nextCursor);
      dropdown.replaceChildren();
      dropdown.classList.remove('is-open');
      queueSave(200);
    });
  });
}

function pageFor(character) {
  if (activeTab === 'Rolls & Ini') {
    if (user.role === 'GM') return rollsAndIniPage();
    return infoPage(character);
  }
  if (activeTab === 'Infos') return infoPage(character);
  if (activeTab === 'Stats') return statsPage(character);
  if (activeTab === 'Currency') return currencyPage(character);
  if (activeTab === 'Monture') return monturePage(character);
  if (activeTab === 'Unique Power') return uniquePowerPage(character);
  if (activeTab === 'Custom Roll') return customRollPage(character);
  return tablePage(activeTab, character);
}

let currentFontScale = 1.0;

function fontSizeControlHtml() {
  const options = [80, 90, 100, 110, 120, 130, 140, 150, 175, 200];
  const optionList = options.map((opt) => {
    const val = opt / 100;
    const isSel = Math.abs(currentFontScale - val) < 0.03;
    return `<option value="${val.toFixed(2)}" ${isSel ? 'selected' : ''}>${opt}%</option>`;
  }).join('');

  return `<div class="font-scale-control" title="Adjust text / character size">
    <span class="font-scale-label">Text</span>
    <button type="button" class="font-scale-btn" id="font-decrease-btn" title="Decrease character size (A-)">A-</button>
    <select id="font-scale-select" class="font-scale-select" title="Select character size">
      ${optionList}
    </select>
    <button type="button" class="font-scale-btn" id="font-increase-btn" title="Increase character size (A+)">A+</button>
  </div>`;
}

function applyFontScale(scale, persist = true) {
  const clamped = Math.max(0.75, Math.min(2.0, Math.round(scale * 100) / 100));
  currentFontScale = clamped;
  document.documentElement.style.setProperty('--font-scale', clamped.toString());

  const select = app.querySelector('#font-scale-select');
  if (select) {
    const closestOption = Array.from(select.options).find((opt) => Math.abs(parseFloat(opt.value) - clamped) < 0.03);
    if (closestOption) {
      select.value = closestOption.value;
    }
  }

  if (persist) {
    try {
      localStorage.setItem('terranova.fontScale', clamped.toString());
    } catch (e) {}
  }

  autoResizeAllTextareas();
}

function restoreSavedFontScale() {
  try {
    const saved = localStorage.getItem('terranova.fontScale');
    if (saved) {
      const scale = parseFloat(saved);
      if (!isNaN(scale)) {
        applyFontScale(scale, false);
      }
    }
  } catch (e) {}
}

function controls(character) {
  const fontControl = fontSizeControlHtml();

  if (user.role !== 'GM') {
    const myChars = getAssignedCharacters(user.id);
    const importBtn = canEditCurrent() ? `<button class="toolbar-button secondary" id="import-sheet-btn" title="Remplir la fiche depuis Google Sheets ou un fichier Excel (.xlsx)">📊 Import Sheet / XLSX</button>` : '';
    if (myChars.length > 1) {
      const options = myChars.map(([id, item]) => `<option value="${esc(id)}" ${id === activeCharacterId ? 'selected' : ''}>${esc(item.name || id)}</option>`).join('');
      return `<div class="sheet-controls">
        <label>Character <select id="player-character-select">${options}</select></label>
        <span class="control-note">(${myChars.length} sheets assigned)</span>
        ${importBtn}
        ${fontControl}
      </div>`;
    } else if (myChars.length === 1 || character) {
      return `<div class="sheet-controls">
        <span class="control-note">Assigned sheet: <strong>${esc(character?.name || 'Character')}</strong></span>
        ${importBtn}
        ${fontControl}
      </div>`;
    }
    return `<div class="sheet-controls">
      <span class="control-note">No character sheet assigned by DM</span>
      ${fontControl}
    </div>`;
  }

  const sortedEntries = getSortedDmCharacterEntries();
  const options = sortedEntries.map(([id, item]) => `<option value="${esc(id)}" ${id === activeCharacterId ? 'selected' : ''}>${esc(item.name || id)}</option>`).join('');
  const assignablePlayers = getAssignablePlayers(character);
  const playerOptions = assignablePlayers.map((player) => {
    let roleLabel = player.role || 'PLAYER';
    if (player.id === user.id && user.role === 'GM') {
      roleLabel = 'GM';
    }
    const statusLabel = player.isOnline ? roleLabel : `${roleLabel} - Offline`;
    const isSelected = character?.ownerId === player.id;
    return `<option value="${esc(player.id)}" ${isSelected ? 'selected' : ''}>${esc(player.name)} (${esc(statusLabel)})</option>`;
  }).join('');
  return `<div class="sheet-controls"><label>Character <select id="character-select">${options || '<option>No sheets</option>'}</select></label><button class="toolbar-button" id="new-character">New sheet</button>${character ? `<button class="toolbar-button danger" id="delete-character" title="Delete current character sheet">Delete sheet</button>` : ''}${character ? `<label>Sheet Name <input type="text" id="sheet-name-input" class="sheet-name-input" value="${esc(character.name || '')}" placeholder="Sheet name" /></label>` : ''}<label>Assign to <select id="owner-select"><option value="">Unassigned</option>${playerOptions}</select></label><button class="toolbar-button secondary" id="export-backup-btn" title="Export all character sheets to a JSON file">Export Backup</button><button class="toolbar-button secondary" id="import-backup-btn" title="Import character sheets from a JSON backup">Import Backup</button><input type="file" id="import-backup-input" accept=".json" style="display:none;" /><button class="toolbar-button secondary" id="import-sheet-btn" title="Remplir la fiche depuis Google Sheets ou un fichier Excel (.xlsx)">📊 Import Sheet / XLSX</button>${fontControl}</div>`;
}

function render(focusPath = null, selectAll = false) {
  const activeEl = document.activeElement;
  let targetPath = focusPath;
  let targetId = null;
  let selStart = null;
  let selEnd = null;

  if (!targetPath && activeEl && app.contains(activeEl)) {
    if (activeEl.dataset?.path) {
      targetPath = activeEl.dataset.path;
      selStart = activeEl.selectionStart;
      selEnd = activeEl.selectionEnd;
    } else if (activeEl.id) {
      targetId = activeEl.id;
    }
  }

  const character = currentCharacter();

  if (user.role !== 'GM' && !character) {
    app.innerHTML = `<div class="sheet-app">
    <main class="sheet-frame unassigned-frame">
      <div class="page-resize-handle page-resize-r" data-direction="r" title="Drag right edge to resize width (Double-click to reset to 50% width)"></div>
      <div class="page-resize-handle page-resize-b" data-direction="b" title="Drag bottom edge to resize height (Double-click to reset size)"></div>
      <div class="page-resize-handle page-resize-l" data-direction="l" title="Drag left edge to resize width (Double-click to reset to 50% width)"></div>
      <div class="page-resize-handle page-resize-br" data-direction="br" title="Drag corner to resize page (Double-click to reset to 50% width)"></div>
      <div class="page-resize-handle page-resize-bl" data-direction="bl" title="Drag corner to resize page (Double-click to reset to 50% width)"></div>
      <div class="unassigned-container">
        <div class="unassigned-card">
          <div class="unassigned-logo-wrap">
            <img src="/boreali-fleur-de-lys.svg" alt="Emblème de Boréalis" class="unassigned-logo-img" />
          </div>
          <h2 class="unassigned-realm">Royaume de Boréalis</h2>
          <p class="unassigned-motto">« Honneur · Force · Devoir et discernement »</p>
          <div class="unassigned-divider"></div>
          <div class="unassigned-message">En attente de l'attribution d'un dossier par le Maître de Jeu</div>
        </div>
      </div>
    </main>
  </div>`;
    bindEvents();
    autoResizeAllTextareas(app);
    return;
  }

  app.innerHTML = `<div class="sheet-app">
    <main class="sheet-frame">
      <div class="page-resize-handle page-resize-r" data-direction="r" title="Drag right edge to resize width (Double-click to reset to 50% width)"></div>
      <div class="page-resize-handle page-resize-b" data-direction="b" title="Drag bottom edge to resize height (Double-click to reset size)"></div>
      <div class="page-resize-handle page-resize-l" data-direction="l" title="Drag left edge to resize width (Double-click to reset to 50% width)"></div>
      <div class="page-resize-handle page-resize-br" data-direction="br" title="Drag corner to resize page (Double-click to reset to 50% width)"></div>
      <div class="page-resize-handle page-resize-bl" data-direction="bl" title="Drag corner to resize page (Double-click to reset to 50% width)"></div>
      <header class="sheet-header">
        <div class="sheet-brand">
          <div class="sheet-logo-container" title="Emblème officiel de Boréalis">
            <img src="/boreali-fleur-de-lys.svg" alt="Boréalis Fleur de Lys" class="sheet-logo-img" />
          </div>
          <div class="sheet-brand-titles">
            <div class="sheet-kicker-row">
              <span class="sheet-realm-badge">ROYAUME DE BORÉALIS</span>
              <span class="sheet-kicker-sep">✦</span>
              <span class="sheet-kicker-motto">Honneur · Force · Devoir et discernement</span>
            </div>
            <div class="sheet-character-header-title">
              <h1 class="sheet-title">${esc(activeTab)}</h1>
              ${character?.name ? `<span class="sheet-char-name-badge"><span class="sheet-char-badge-label">Dossier:</span> <strong class="sheet-char-badge-name">${esc(character.name)}</strong></span>` : ''}
            </div>
          </div>
        </div>
        <div class="sheet-meta">
          <div class="sheet-meta-workspace">
            <span class="sheet-workspace-role">${user.role === 'GM' ? 'Commandement MJ' : 'Registre Citoyen'}</span>
            <span class="sheet-workspace-user">${esc(user.name)}</span>
          </div>
          <div class="sheet-meta-status-row">
            ${formulaReferencePopoverHtml(character)}
            <span class="cloud-status" id="cloud-status"><span class="cloud-status-pulse"></span>Registre synchronisé</span>
          </div>
        </div>
      </header>
      ${controls(character)}
      <nav class="sheet-tabs" aria-label="Character sheet tabs">
        ${getAvailableTabs().map((tab) => `<button class="sheet-tab${tab === activeTab ? ' active' : ''}" data-tab="${esc(tab)}">${esc(tab)}</button>`).join('')}
      </nav>
      <div class="sheet-body">
        <div class="sheet-status">
          <span>REGISTRE OFFICIEL <strong>${esc(activeTab)}</strong></span>
          <span>${character || activeTab === 'Rolls & Ini' ? '✦ SAUVEGARDE EN TEMPS RÉEL' : 'EN ATTENTE D\'ATTRIBUTION'}</span>
        </div>
        ${(character || activeTab === 'Rolls & Ini') ? pageFor(character) : '<div class="empty-note">The DM has not assigned a character sheet to this player yet.</div>'}
      </div>
    </main>
    ${addXpModalHtml(character)}
    ${dependentSkillRollModalHtml()}
    ${actionTotalRollModalHtml()}
    ${importSheetModalHtml(character)}
    ${addManaPoolModalHtml()}
  </div>`;
  bindEvents();
  autoResizeAllTextareas(app);
  updateRollBannerOverflow();
  requestAnimationFrame(updateRollBannerOverflow);

  if (targetPath) {
    const el = app.querySelector(`[data-path="${targetPath.replace(/"/g, '\\"')}"]`);
    if (el) {
      el.focus();
      if (selectAll) {
        el.select?.();
      } else if (typeof selStart === 'number' && typeof selEnd === 'number' && typeof el.setSelectionRange === 'function') {
        try {
          el.setSelectionRange(selStart, selEnd);
        } catch (e) {}
      }
    }
  } else if (targetId) {
    const el = app.querySelector(`#${CSS.escape(targetId)}`);
    if (el) {
      el.focus();
    }
  }
}

function getPath(path) {
  return path.split('.').reduce((value, key) => value?.[key], currentCharacter()?.data);
}

function setPath(path, value) {
  const character = currentCharacter();
  if (!character || !canEditCurrent()) return;
  const parts = path.split('.');
  if (parts[0] === 'tables' && parts[1] === 'DM note' && user.role !== 'GM') return;
  let target = character.data;
  parts.slice(0, -1).forEach((part, index) => {
    if (target[part] == null || typeof target[part] !== 'object') {
      target[part] = /^\d+$/.test(parts[index + 1]) ? [] : {};
    }
    target = target[part];
  });
  target[parts.at(-1)] = value;
  character.updatedAt = Date.now();
  state.updatedAt = Date.now();
}

const CLOUD_API_BASE = '';
let isCloudAvailable = true;
let lastCloudSyncSuccess = false;
let pendingDeletedCharacterIds = new Set();

function updateCloudStatus(customText = null) {
  const status = document.querySelector('#cloud-status');
  if (!status) return;
  if (customText) {
    status.textContent = customText;
    return;
  }
  if (isCloudAvailable && lastCloudSyncSuccess) {
    status.textContent = 'D1 Database: Synced';
  } else if (isCloudAvailable) {
    status.textContent = 'D1 Database ready';
  } else {
    status.textContent = 'Connecting to D1 Database...';
  }
}

async function fetchCloudState() {
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 8000);
    const res = await fetch(`${CLOUD_API_BASE}/api/character-sheets?_t=${Date.now()}`, {
      method: 'GET',
      headers: {
        'Accept': 'application/json',
        'Cache-Control': 'no-cache, no-store, must-revalidate',
        'Pragma': 'no-cache'
      },
      cache: 'no-store',
      signal: controller.signal
    });
    clearTimeout(timeoutId);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    isCloudAvailable = true;
    lastCloudSyncSuccess = true;
    return data;
  } catch (err) {
    console.warn('[CloudStorage] Could not fetch state from database:', err.message);
    isCloudAvailable = false;
    return null;
  }
}

async function saveCloudState(payload, deletedIds = []) {
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 10000);
    const res = await fetch(`${CLOUD_API_BASE}/api/sync`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
        'Cache-Control': 'no-cache, no-store, must-revalidate',
        'Pragma': 'no-cache'
      },
      cache: 'no-store',
      body: JSON.stringify({ ...payload, deletedCharacterIds: deletedIds }),
      signal: controller.signal
    });
    clearTimeout(timeoutId);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const result = await res.json();
    isCloudAvailable = true;
    lastCloudSyncSuccess = true;
    return result;
  } catch (err) {
    console.warn('[CloudStorage] Could not save state to database:', err.message);
    isCloudAvailable = false;
    lastCloudSyncSuccess = false;
    return null;
  }
}

async function deleteCloudCharacter(charId) {
  pendingDeletedCharacterIds.add(charId);
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(`${CLOUD_API_BASE}/api/characters/${encodeURIComponent(charId)}`, {
      method: 'DELETE',
      headers: {
        'Accept': 'application/json',
        'Cache-Control': 'no-cache, no-store, must-revalidate',
        'Pragma': 'no-cache'
      },
      cache: 'no-store',
      signal: controller.signal
    });
    clearTimeout(timeoutId);
    if (res.ok) {
      pendingDeletedCharacterIds.delete(charId);
    }
  } catch (err) {
    console.warn('[CloudStorage] Could not immediately delete character in database:', err.message);
  }
}

let saveTimeout = null;
let isSaving = false;
let pendingSave = false;
let lastSavedHash = null;

function getSaveHash(data) {
  try {
    return JSON.stringify({
      characters: data?.characters || {},
      assignments: data?.assignments || {},
      rollHistoryCount: (data?.rollHistory || []).length,
      initiativeTracker: data?.initiativeTracker || {},
      knownPlayers: data?.knownPlayers || {}
    });
  } catch (e) {
    return '';
  }
}

function mergeStates(...states) {
  const validStates = states.filter((s) => s && typeof s === 'object');
  if (validStates.length === 0) {
    return {
      characters: {},
      assignments: {},
      rollHistory: [],
      initiativeTracker: {},
      knownPlayers: {},
      updatedAt: Date.now()
    };
  }

  const maxUpdatedAt = Math.max(0, ...validStates.map((s) => s.updatedAt || 0));

  const merged = {
    updatedAt: maxUpdatedAt || Date.now(),
    characters: {},
    assignments: {},
    initiativeTracker: {},
    knownPlayers: {},
    rollHistory: []
  };

  validStates.forEach((s) => {
    Object.assign(merged.assignments, s.assignments || {});
    Object.assign(merged.initiativeTracker, s.initiativeTracker || {});
    Object.assign(merged.knownPlayers, s.knownPlayers || {});
  });

  const allCharIds = new Set();
  validStates.forEach((s) => {
    Object.keys(s.characters || {}).forEach((id) => allCharIds.add(id));
  });

  allCharIds.forEach((id) => {
    if (pendingDeletedCharacterIds.has(id)) {
      return;
    }
    let latestChar = null;
    let latestTime = -1;

    validStates.forEach((s) => {
      const char = s.characters?.[id];
      if (char) {
        const time = char.updatedAt || s.updatedAt || 0;
        if (time >= latestTime) {
          latestTime = time;
          latestChar = char;
        }
      }
    });

    if (latestChar) {
      merged.characters[id] = latestChar;
    }
  });

  const newAssignments = {};
  Object.entries(merged.characters).forEach(([cId, c]) => {
    if (c.ownerId) {
      newAssignments[c.ownerId] ??= [];
      if (!newAssignments[c.ownerId].includes(cId)) {
        newAssignments[c.ownerId].push(cId);
      }
    }
  });
  merged.assignments = newAssignments;

  const historyMap = new Map();
  validStates.forEach((s) => {
    (s.rollHistory || []).forEach((r) => {
      if (r && r.id) historyMap.set(r.id, r);
    });
  });
  merged.rollHistory = Array.from(historyMap.values()).sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0)).slice(0, 200);

  return merged;
}

function queueSave(delay = 400) {
  updateCloudStatus('Saving to database...');

  if (saveTimeout) {
    clearTimeout(saveTimeout);
  }
  saveTimeout = setTimeout(() => {
    saveTimeout = null;
    save().catch((error) => console.error('Failed to save character sheet:', error));
  }, delay);
}

async function save() {
  if (saveTimeout) {
    clearTimeout(saveTimeout);
    saveTimeout = null;
  }

  syncDmNoteRows(state.characters, sharedDmNoteRows);
  const currentHash = getSaveHash(state);
  if (currentHash === lastSavedHash && lastSavedHash !== null && !pendingSave && pendingDeletedCharacterIds.size === 0) {
    updateCloudStatus();
    return;
  }

  if (isSaving) {
    pendingSave = true;
    return;
  }

  isSaving = true;
  updateCloudStatus('Saving to database...');
  state.updatedAt = Date.now();
  const payload = { ...state, updatedAt: state.updatedAt };

  // Ensure character sheets are NEVER stored in browser cache / localStorage
  purgeBrowserCharacterCache();

  try {
    // 1. Save to Cloud Database (PostgreSQL / Cloudflare)
    const deletedIds = Array.from(pendingDeletedCharacterIds);
    try {
      const cloudRes = await saveCloudState(payload, deletedIds);
      if (cloudRes && cloudRes.success) {
        deletedIds.forEach((id) => pendingDeletedCharacterIds.delete(id));
      }
    } catch (err) {
      console.warn('Failed to save to cloud database:', err);
    }

    // 2. Broadcast real-time update in memory to other room peers via OBR broadcast
    if (OBR.isAvailable) {
      try {
        if (OBR.broadcast?.sendMessage) {
          const char = currentCharacter();
          if (char && activeCharacterId) {
            OBR.broadcast.sendMessage('terranova/character-update', {
              characterId: activeCharacterId,
              character: char,
              updatedAt: char.updatedAt || state.updatedAt,
              senderId: user.id
            }, { destination: 'REMOTE' });
          }
        }
      } catch (e) {}
    }

    lastSavedHash = currentHash;
  } finally {
    isSaving = false;
    if (pendingSave) {
      pendingSave = false;
      setTimeout(() => save(), 250);
    }
  }

  updateCloudStatus();
}

async function load() {
  updateCloudStatus('Loading from database...');

  // Ensure character sheets are NEVER stored in browser cache / localStorage
  purgeBrowserCharacterCache();

  // Fetch state directly from Cloud Database
  let cloudState = null;
  try {
    cloudState = await fetchCloudState();
  } catch (e) {
    console.warn('Failed to load database state:', e);
  }

  state = cloudState || {
    characters: {},
    assignments: {},
    rollHistory: [],
    initiativeTracker: {},
    knownPlayers: {},
    updatedAt: Date.now()
  };
  state.characters ??= {};
  state.assignments ??= {};
  state.rollHistory ??= [];
  state.initiativeTracker ??= {};
  state.knownPlayers ??= {};

  updateKnownPlayers(players);

  Object.values(state.characters).forEach((char) => {
    if (char) {
      if (char.ownerId && !char.ownerName) {
        const foundPlayer = state.knownPlayers?.[char.ownerId] || (players || []).find((p) => p.id === char.ownerId) || (char.ownerId === user.id ? user : null);
        if (foundPlayer?.name) {
          char.ownerName = foundPlayer.name;
        }
      }
      if (char.ownerId && char.ownerName) {
        registerKnownPlayer(char.ownerId, char.ownerName, char.ownerId === user.id ? user.role : 'PLAYER');
      }
      if (char.data) {
        char.data.tables ??= {};
        if (isSkillsEmpty(char.data.tables.Skills)) {
          char.data.tables.Skills = DEFAULT_SKILLS_ROWS.map((row) => [...row]);
        }
        Object.keys(char.data.tables).forEach((tName) => {
          const tVal = char.data.tables[tName];
          if (tVal && typeof tVal === 'object' && !Array.isArray(tVal)) {
            char.data.tables[tName] = Object.keys(tVal).sort((a, b) => Number(a) - Number(b)).map((k) => tVal[k]);
          }
        });
      }
    }
  });
  initializeSharedDmNotesFromCharacters();

  try {
    if (!OBR.isAvailable) {
      const savedUser = JSON.parse(localStorage.getItem('terranova.currentUser') || 'null');
      if (savedUser && savedUser.id) {
        user.id = savedUser.id;
        user.name = savedUser.name || user.name;
        user.role = savedUser.role || user.role;
      }
      const savedPlayers = JSON.parse(localStorage.getItem('terranova.players') || 'null');
      if (Array.isArray(savedPlayers) && savedPlayers.length) {
        players = savedPlayers;
      }
    }

    const savedCharId = localStorage.getItem('terranova.activeCharId');
    if (savedCharId && state.characters[savedCharId]) {
      if (user.role === 'GM') {
        activeCharacterId = savedCharId;
      } else {
        const myChars = getAssignedCharacters(user.id);
        if (myChars.some(([id]) => id === savedCharId)) {
          activeCharacterId = savedCharId;
        }
      }
    }

    const savedTab = localStorage.getItem('terranova.activeTab');
    if (savedTab && getAvailableTabs().includes(savedTab)) {
      activeTab = savedTab;
    } else {
      activeTab = 'Infos';
    }
  } catch (e) {}

  lastSavedHash = getSaveHash(state);

  if (OBR.isAvailable && user.role === 'GM' && !Object.keys(state.characters).length) {
    activeCharacterId = crypto.randomUUID();
    state.characters[activeCharacterId] = blankCharacter('Character 1');
    syncDmNoteRows(state.characters, sharedDmNoteRows);
    await save();
  }

  if (user.role === 'GM') {
    if (!activeCharacterId || !state.characters[activeCharacterId]) {
      const sorted = getSortedDmCharacterEntries();
      activeCharacterId = sorted[0]?.[0] || Object.keys(state.characters)[0] || null;
    }
  } else {
    const myChars = getAssignedCharacters(user.id);
    if (!activeCharacterId || !myChars.some(([id]) => id === activeCharacterId)) {
      activeCharacterId = myChars[0]?.[0] || null;
    }
    if (activeTab === 'Rolls & Ini' || !getAvailableTabs().includes(activeTab)) {
      activeTab = 'Infos';
    }
  }

  updateCloudStatus();

  // Ensure character sheets are NEVER stored in browser cache / localStorage
  purgeBrowserCharacterCache();
}

let lastObrSyncTime = 0;
let obrSyncTimeout = null;
let isObrResizing = false;
let pendingObrSize = null;
let isObrReady = false;

function isPopoutMode() {
  try {
    return window.self === window.top || Boolean(window.opener);
  } catch (e) {
    return false;
  }
}

async function doSyncObrSize(w, h) {
  if (!OBR.isAvailable) return;
  if (isObrResizing) {
    pendingObrSize = { w, h };
    return;
  }
  isObrResizing = true;
  try {
    const promises = [];
    if (OBR.action?.setWidth) promises.push(OBR.action.setWidth(w));
    if (OBR.action?.setHeight) promises.push(OBR.action.setHeight(h));
    if (OBR.popover?.setWidth) {
      try {
        promises.push(OBR.popover.setWidth(w));
      } catch (e) {}
    }
    if (OBR.popover?.setHeight) {
      try {
        promises.push(OBR.popover.setHeight(h));
      } catch (e) {}
    }
    await Promise.all(promises);
  } catch (e) {
  } finally {
    isObrResizing = false;
    lastObrSyncTime = Date.now();
    if (pendingObrSize) {
      const next = pendingObrSize;
      pendingObrSize = null;
      setTimeout(() => {
        doSyncObrSize(next.w, next.h);
      }, 50);
    }
  }
}

function scheduleSyncObrSize(w, h, immediate = false) {
  if (!OBR.isAvailable) return;

  if (immediate) {
    if (obrSyncTimeout) {
      clearTimeout(obrSyncTimeout);
      obrSyncTimeout = null;
    }
    doSyncObrSize(w, h);
    return;
  }

  const now = Date.now();
  const timeSinceLast = now - lastObrSyncTime;
  const THROTTLE_MS = 150;

  if (timeSinceLast >= THROTTLE_MS && !isObrResizing) {
    if (obrSyncTimeout) {
      clearTimeout(obrSyncTimeout);
      obrSyncTimeout = null;
    }
    doSyncObrSize(w, h);
  } else {
    if (!obrSyncTimeout) {
      const delay = Math.max(30, THROTTLE_MS - timeSinceLast);
      obrSyncTimeout = setTimeout(() => {
        obrSyncTimeout = null;
        doSyncObrSize(w, h);
      }, delay);
    } else {
      pendingObrSize = { w, h };
    }
  }
}

function applyPageSize(w, h, persist = true, immediate = false) {
  if (isPopoutMode()) {
    document.documentElement.style.setProperty('--sheet-width', '100%');
    document.documentElement.style.setProperty('--sheet-height', '100%');
    return;
  }

  const clampedW = Math.max(480, Math.min(2560, Math.round(w)));
  const clampedH = Math.max(400, Math.min(2000, Math.round(h)));

  document.documentElement.style.setProperty('--sheet-width', `${clampedW}px`);
  document.documentElement.style.setProperty('--sheet-height', `${clampedH}px`);

  scheduleSyncObrSize(clampedW, clampedH, immediate || persist);

  if (persist) {
    try {
      localStorage.setItem('terranova.windowDimensions', JSON.stringify({ width: clampedW, height: clampedH }));
    } catch (e) {}
  }
}

async function getDefaultWindowDimensions() {
  let screenWidth = 1920;
  let screenHeight = 1080;

  if (typeof window !== 'undefined') {
    screenWidth = window.screen?.availWidth || window.screen?.width || window.outerWidth || 1920;
    screenHeight = window.screen?.availHeight || window.screen?.height || window.outerHeight || 1080;
  }

  let windowWidth = screenWidth;
  let windowHeight = screenHeight;

  if (isPopoutMode()) {
    windowWidth = window.innerWidth || screenWidth;
    windowHeight = window.innerHeight || screenHeight;
    return {
      width: Math.max(480, Math.min(2560, windowWidth)),
      height: Math.max(400, Math.min(2000, windowHeight)),
    };
  }

  if (OBR.isAvailable && isObrReady && OBR.viewport?.getWidth) {
    try {
      const vWidth = await OBR.viewport.getWidth();
      if (typeof vWidth === 'number' && vWidth > 0) {
        windowWidth = vWidth;
      }
    } catch (e) {
      console.warn('Failed to get OBR viewport width:', e);
    }
  }

  if (OBR.isAvailable && isObrReady && OBR.viewport?.getHeight) {
    try {
      const vHeight = await OBR.viewport.getHeight();
      if (typeof vHeight === 'number' && vHeight > 0) {
        windowHeight = vHeight;
      }
    } catch (e) {
      console.warn('Failed to get OBR viewport height:', e);
    }
  }

  // Default width is 50% of the window/viewport size
  const defaultWidth = Math.round(windowWidth * 0.5);
  const defaultHeight = Math.round(windowHeight * 0.88);

  return {
    width: Math.max(480, Math.min(2560, defaultWidth)),
    height: Math.max(400, Math.min(2000, defaultHeight)),
  };
}

async function restoreSavedWindowSize() {
  if (isPopoutMode()) {
    document.documentElement.style.setProperty('--sheet-width', '100%');
    document.documentElement.style.setProperty('--sheet-height', '100%');
    return;
  }

  try {
    const saved = JSON.parse(localStorage.getItem('terranova.windowDimensions') || 'null');
    if (saved?.width && saved?.height) {
      applyPageSize(saved.width, saved.height, false, true);
      return;
    }
  } catch (e) {}

  const defaults = await getDefaultWindowDimensions();
  applyPageSize(defaults.width, defaults.height, false, true);
}

// Initial quick sizing right away before full async OBR ready
if (typeof window !== 'undefined') {
  try {
    if (isPopoutMode()) {
      document.documentElement.style.setProperty('--sheet-width', '100%');
      document.documentElement.style.setProperty('--sheet-height', '100%');
    } else {
      const saved = JSON.parse(localStorage.getItem('terranova.windowDimensions') || 'null');
      if (saved?.width && saved?.height) {
        document.documentElement.style.setProperty('--sheet-width', `${saved.width}px`);
        document.documentElement.style.setProperty('--sheet-height', `${saved.height}px`);
      } else {
        const screenW = window.screen?.availWidth || window.screen?.width || 1920;
        const initialW = Math.max(480, Math.min(2560, Math.round(screenW * 0.5)));
        document.documentElement.style.setProperty('--sheet-width', `${initialW}px`);
      }
    }
  } catch (e) {}

  window.addEventListener('resize', () => {
    if (isPopoutMode()) {
      document.documentElement.style.setProperty('--sheet-width', '100%');
      document.documentElement.style.setProperty('--sheet-height', '100%');
    }
    autoResizeAllTextareas();
    updateRollBannerOverflow();
  });
}

async function initialise() {
  // Apply size as soon as script runs
  await restoreSavedWindowSize();

  if (OBR.isAvailable) {
    await new Promise((resolve) => OBR.onReady(resolve));
    isObrReady = true;
    user.id = await OBR.player.getId();
    const currentName = await OBR.player.getName();
    const currentRole = await OBR.player.getRole();
    user.name = currentName || user.name;
    user.role = currentRole || user.role;
    try {
      players = (await OBR.party.getPlayers()) || [];
    } catch (e) {
      console.warn('Failed to get players:', e);
    }

    // Sync size immediately upon OBR ready and again with small delays to ensure popout/popover window catches it
    await restoreSavedWindowSize();
    setTimeout(() => { restoreSavedWindowSize(); }, 50);
    setTimeout(() => { restoreSavedWindowSize(); }, 200);

    if (OBR.action?.onOpenChange) {
      OBR.action.onOpenChange(async (isOpen) => {
        if (isOpen) {
          await restoreSavedWindowSize();
          setTimeout(() => { restoreSavedWindowSize(); }, 50);
        }
      });
    }

    OBR.player.onChange((player) => {
      if (player) {
        if (player.id) user.id = player.id;
        updateUserRole(player.role, player.name);
        registerKnownPlayer(user.id, user.name, user.role);
        let charsUpdated = false;
        Object.values(state.characters || {}).forEach((c) => {
          if (c.ownerId === user.id && c.ownerName !== user.name) {
            c.ownerName = user.name;
            c.updatedAt = Date.now();
            charsUpdated = true;
          }
        });
        if (charsUpdated && user.role === 'GM') {
          queueSave(500);
        }
        render();
      }
    });

    OBR.party.onChange((nextPlayers) => {
      players = nextPlayers || [];
      updateKnownPlayers(players);
      let charsUpdated = false;
      Object.values(state.characters || {}).forEach((c) => {
        if (c.ownerId) {
          const matching = players.find((p) => p.id === c.ownerId);
          if (matching && matching.name && c.ownerName !== matching.name) {
            c.ownerName = matching.name;
            c.updatedAt = Date.now();
            charsUpdated = true;
          }
        }
      });
      const me = players.find((p) => p.id === user.id);
      if (me) {
        updateUserRole(me.role, me.name);
      }
      try {
        localStorage.setItem('terranova.players', JSON.stringify(players));
      } catch (e) {}
      if (charsUpdated && user.role === 'GM') {
        queueSave(500);
      }
      render();
    });

    OBR.broadcast.onMessage('terranova/character-update', (event) => {
      const data = event.data;
      if (!data) return;
      if (data.senderId && data.senderId === user.id) {
        return;
      }
      if (data.characterId && data.character) {
        const existing = state.characters[data.characterId];
        const existingTime = existing?.updatedAt || 0;
        const incomingTime = data.updatedAt || data.character.updatedAt || 0;
        if (!existing || incomingTime > existingTime) {
          state.characters[data.characterId] = data.character;
          const incomingDmNotes = data.character.data?.tables?.['DM note'];
          if (incomingDmNotes !== undefined) {
            sharedDmNoteRows = normalizeDmNoteRows(incomingDmNotes);
            syncDmNoteRows(state.characters, sharedDmNoteRows, incomingTime || Date.now());
          }
          state.updatedAt = Math.max(state.updatedAt || 0, incomingTime || Date.now());
          // Never store character sheets in browser storage
          purgeBrowserCharacterCache();
          if (user.role === 'GM') {
            queueSave(500);
          }
          render();
        }
      }
    });

    OBR.broadcast.onMessage('terranova/stat-roll-start', (event) => {
      const rollInfo = event.data;
      if (rollInfo && rollInfo.rollId) {
        pendingStatRolls.set(rollInfo.rollId, rollInfo);
      }
    });

    OBR.broadcast.onMessage('dice-plus/roll-result', (event) => {
      const data = event.data;
      if (!data || !data.result) return;
      const rollId = data.rollId;

      const resultObj = data.result;
      const rawDie = resultObj.groups?.[0]?.dice?.[0]?.value ?? resultObj.groups?.[0]?.total;
      const totalVal = resultObj.totalValue ?? resultObj.total;

      let rollInfo = pendingStatRolls.get(rollId);
      if (!rollInfo) {
        for (const [pId, pInfo] of pendingStatRolls.entries()) {
          if (pInfo.playerId === data.playerId && Date.now() - pInfo.timestamp < 45000) {
            rollInfo = pInfo;
            pendingStatRolls.delete(pId);
            break;
          }
        }
      } else {
        pendingStatRolls.delete(rollId);
      }

      const isD100 = data.diceNotation?.toLowerCase().includes('d100')
        || data.diceCounts?.d100 > 0
        || rollInfo?.type === 'stat';
      const isEligibleD100 = isD100 && rollInfo?.type !== 'damage' && rollInfo?.type !== 'initiative';
      const isMyRoll = (rollInfo?.playerId || data.playerId) === user.id;
      let finalRawDie = rawDie;
      let appliedQuickAccessD100Mode = null;
      if (isEligibleD100 && isMyRoll && quickAccessD100Mode) {
        const mode = quickAccessD100Mode;
        quickAccessD100Mode = '';
        if (typeof rawDie === 'number') {
          const invertedRoll = rawDie === 100
            ? 100
            : Number(String(rawDie).padStart(2, '0').split('').reverse().join(''));
          if ((mode === 'chance' && invertedRoll > rawDie)
            || (mode === 'malchance' && invertedRoll < rawDie)) {
            finalRawDie = invertedRoll;
            appliedQuickAccessD100Mode = mode;
          }
        }
        render();
      }

      if (rollInfo) {
        if (rollInfo.type === 'damage') {
          const rolledTotal = typeof totalVal === 'number' ? totalVal : (typeof rawDie === 'number' ? rawDie : 1);
          const diceList = resultObj.groups?.flatMap((g) => g.dice?.map((d) => d.value) || []) || [];
          let finalRoll = Math.floor(rolledTotal * (Number(rollInfo.multiplier) || 1));
          let formulaRollGroups = null;
          if (rollInfo.formulaDiceGroups && diceList.length >= rollInfo.count) {
            let dieIndex = 0;
            let weightedDiceTotal = 0;
            formulaRollGroups = [];
            for (const group of rollInfo.formulaDiceGroups) {
              let groupTotal = 0;
              const groupRolls = [];
              for (let index = 0; index < group.count; index++) {
                const dieValue = Number(diceList[dieIndex++]) || 0;
                groupRolls.push(dieValue);
                groupTotal += dieValue;
              }
              for (const step of group.multiplierSteps) {
                groupTotal = step.operator === '*'
                  ? Math.floor(groupTotal * step.value)
                  : Math.floor(groupTotal / step.value);
              }
              weightedDiceTotal += groupTotal * group.sign;
              formulaRollGroups.push({ ...group, rolls: groupRolls });
            }
            finalRoll = Math.floor(weightedDiceTotal + (Number(rollInfo.flatBonus) || 0));
          }
          displayAndAnnounceDamageResult(
            rollInfo.weaponName || rollInfo.label,
            rollInfo.modLabel || '',
            rollInfo.diceStr || (rollInfo.count && rollInfo.sides ? `${rollInfo.count}D${rollInfo.sides}` : '1D10'),
            rollInfo.sides || 10,
            diceList,
            rollInfo.flatBonus || 0,
            finalRoll,
            rollInfo.charName,
            data.playerName || rollInfo.playerName,
            isMyRoll,
            rollInfo.rollId,
            rollInfo.formulaDiceGroups ? 1 : (Number(rollInfo.multiplier) || 1),
            formulaRollGroups
          );
        } else if (rollInfo.type === 'initiative') {
          const bonus = parseInt(rollInfo.bonus) || 0;
          let d12 = typeof rawDie === 'number' ? rawDie : (typeof totalVal === 'number' ? totalVal - bonus : 0);
          let finalTotal = typeof totalVal === 'number' ? totalVal : (d12 + bonus);

          // If totalVal was missing the modifier addition or only had raw die
          if (finalTotal === d12 && bonus !== 0) {
            finalTotal = d12 + bonus;
          }

          displayAndAnnounceInitiativeResult(
            rollInfo.label,
            bonus,
            d12,
            finalTotal,
            rollInfo.charName,
            data.playerName || rollInfo.playerName,
            isMyRoll,
            rollInfo.characterId,
            rollInfo.rollId
          );
        } else {
          const finalRoll = typeof finalRawDie === 'number' ? finalRawDie : (typeof totalVal === 'number' ? totalVal : 1);
          displayAndAnnounceRollResult(
            rollInfo.statName,
            rollInfo.statValue,
            finalRoll,
            rollInfo.charName,
            data.playerName || rollInfo.playerName,
            isMyRoll,
            rollInfo.rollId,
            rollInfo.targetTier || 'standard',
            rollInfo.columnShift || 0,
            rollInfo.vsIntensity ?? null,
            appliedQuickAccessD100Mode,
            appliedQuickAccessD100Mode ? rawDie : null,
            rollInfo.actionTotalRoll || null,
            rollInfo.characterId || null,
            rollInfo.actionMeta || null
          );
        }
      } else {
        const isD12 = data.diceNotation?.toLowerCase().includes('d12') || data.diceCounts?.d12 > 0;
        const finalRoll = typeof finalRawDie === 'number' ? finalRawDie : (typeof totalVal === 'number' ? totalVal : null);
        if (isD100) {
          if (finalRoll === 1) {
            playCritSound('crit-fail', data.rollId || Date.now());
          } else if (finalRoll === 100) {
            playCritSound('crit-success', data.rollId || Date.now());
          }
        }

        if (finalRoll !== null) {
          addRollToHistory({
            id: data.rollId || `tray_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
            timestamp: data.timestamp || Date.now(),
            type: isD100 ? 'd100' : (isD12 ? 'd12' : 'dice-tray'),
            charName: data.playerName || 'Player',
            playerName: data.playerName || 'Player',
            statName: `Dice Roll (${data.diceNotation || 'Dice Tray'})`,
            detail: `Result: ${finalRoll} (Notation: ${data.diceNotation || 'Tray'})`,
            roll: finalRoll,
            outcomeType: finalRoll === 1 && isD100 ? 'crit-fail' : (finalRoll === 100 && isD100 ? 'crit-success' : 'tray'),
            outcomeLabel: finalRoll === 1 && isD100 ? 'Critical Failure' : (finalRoll === 100 && isD100 ? 'Critical Success' : `Total: ${finalRoll}`),
            colorTone: finalRoll === 1 && isD100 ? 'crit' : (finalRoll === 100 && isD100 ? 'crit' : 'white')
          });
          render();
        }
      }
    });

    OBR.broadcast.onMessage('terranova/stat-roll-result', (event) => {
      const data = event.data;
      if (data && (typeof data.roll === 'number' || typeof data.total === 'number')) {
        if (data.rollMode === 'chance' || data.rollMode === 'malchance') {
          activeRollResult = data;
        }
        if (data.statName) {
          playNaturalRollCritSound(data.rawRoll ?? data.roll, data.rollId || data.timestamp);
        } else {
          const outcome = data.outcomeType || (data.roll === 1 ? 'crit-fail' : (data.roll === 100 ? 'crit-success' : null));
          if (outcome) {
            playCritSound(outcome, data.rollId || data.timestamp);
          }
        }

        if (data.type === 'initiative') {
          addRollToHistory({
            id: data.rollId || `ini_${data.timestamp}_${data.charName}`,
            timestamp: data.timestamp || Date.now(),
            type: 'initiative',
            charName: data.charName || 'Character',
            playerName: data.playerName || 'Player',
            statName: `Initiative (${data.label || 'Standard'})`,
            detail: `1D12 (${data.d12}) ${data.bonus >= 0 ? `+ ${data.bonus}` : `- ${Math.abs(data.bonus)}`} = ${data.total}`,
            roll: data.total,
            outcomeType: 'initiative',
            outcomeLabel: `Initiative: ${data.total}`,
            colorTone: 'green'
          });
          recordInitiative(data.characterId, data.charName, data.playerName, null, data.label, data.bonus, data.d12, data.total, data.rollId || null);
        } else if (data.statName) {
          const shiftSuffix = (typeof data.columnShift === 'number' && data.columnShift !== 0) ? ` [CS: ${data.columnShift > 0 ? '+' + data.columnShift : data.columnShift}]` : '';
          const targetSuffix = data.targetTier && data.targetTier !== 'standard' ? ` [Target: ${data.targetTier.toUpperCase()}${data.karmaCost > 0 ? ', Karma: ' + data.karmaCost : ''}]` : '';
          addRollToHistory({
            id: data.rollId || `stat_${data.timestamp}_${data.charName}`,
            timestamp: data.timestamp || Date.now(),
            type: 'stat',
            charName: data.charName || 'Character',
            playerName: data.playerName || 'Player',
            statName: data.targetTier && data.targetTier !== 'standard' ? `${data.statName} (${data.targetTier.toUpperCase()})` : data.statName,
            statValue: data.statValue,
            rankName: data.rankName,
            detail: `D100 = ${data.roll} (${data.statValue} ➔ ${data.rankName})${shiftSuffix}${targetSuffix}`,
            roll: data.roll,
            outcomeType: data.outcomeType,
            outcomeLabel: data.outcomeLabel,
            colorTone: data.colorTone
          });
        }

        render();
      }
    });

    OBR.broadcast.onMessage('terranova/sound-effect', (event) => {
      const data = event.data;
      if (data?.sound === 'wrong-answer') {
        const played = playWrongAnswerSound(false, data.soundId || null);
        if (played && data.playerId !== user.id && OBR.notification?.show) {
          const senderName = String(data.playerName || 'Un joueur').trim() || 'Un joueur';
          OBR.notification.show(`${senderName} as essayer de CHEATER !!!!`, 'WARNING');
        }
      }
    });
  }
  await load();
  await restoreSavedWindowSize();
  restoreSavedFontScale();
  render();
}

function bindEvents() {
  const formulaReference = app.querySelector('#formula-reference');
  const formulaReferenceButton = formulaReference?.querySelector('.formula-reference-button');
  const setFormulaReferenceOpen = (open) => {
    formulaReference?.classList.toggle('is-open', open);
    formulaReferenceButton?.setAttribute('aria-expanded', String(open));
  };
  formulaReference?.addEventListener('mouseenter', () => setFormulaReferenceOpen(true));
  formulaReference?.addEventListener('mouseleave', () => {
    if (!formulaReference.classList.contains('is-pinned')) setFormulaReferenceOpen(false);
  });
  formulaReference?.addEventListener('focusin', () => setFormulaReferenceOpen(true));
  formulaReference?.addEventListener('focusout', (event) => {
    if (!formulaReference.contains(event.relatedTarget) && !formulaReference.classList.contains('is-pinned')) {
      setFormulaReferenceOpen(false);
    }
  });
  formulaReference?.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      formulaReference.classList.remove('is-pinned');
      setFormulaReferenceOpen(false);
      formulaReferenceButton?.focus();
    }
  });
  formulaReference?.querySelector('.formula-reference-search')?.addEventListener('input', (event) => {
    const query = event.currentTarget.value.trim().toLocaleLowerCase();
    let visibleItems = 0;
    formulaReference.querySelectorAll('.formula-reference-group').forEach((group) => {
      const items = group.querySelectorAll('[data-formula-reference-item]');
      let groupHasVisibleItem = !query && items.length === 0;
      items.forEach((item) => {
        const matches = !query || item.textContent.toLocaleLowerCase().includes(query);
        item.hidden = !matches;
        groupHasVisibleItem ||= matches;
        if (matches) visibleItems++;
      });
      group.hidden = !groupHasVisibleItem;
    });
    const noResults = formulaReference.querySelector('.formula-reference-no-results');
    if (noResults) noResults.hidden = visibleItems > 0;
  });
  formulaReferenceButton?.addEventListener('click', () => {
    const pinned = formulaReference.classList.toggle('is-pinned');
    setFormulaReferenceOpen(pinned || formulaReference.matches(':hover'));
  });

  app.querySelectorAll('[data-tab]').forEach((button) => button.addEventListener('click', () => {
    const tabName = button.dataset.tab;
    if (getAvailableTabs().includes(tabName)) {
      activeTab = tabName;
      try {
        localStorage.setItem('terranova.activeTab', activeTab);
      } catch (e) {}
      render();
    }
  }));
  app.querySelectorAll('textarea').forEach((textarea) => {
    autoResizeTextarea(textarea);
    textarea.addEventListener('input', () => {
      autoResizeTextarea(textarea);
    });
  });
  app.querySelector('#dismiss-roll-result')?.addEventListener('click', () => {
    activeRollResult = null;
    render();
  });
  app.querySelectorAll('[data-roll-initiative]').forEach((cell) => {
    cell.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const label = cell.dataset.rollInitiative;
      const bonus = cell.dataset.bonus ?? 0;
      if (label) {
        rollInitiative(label, bonus);
      }
    });
  });
  app.querySelectorAll('[data-roll-stat]').forEach((cell) => {
    cell.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const stat = cell.dataset.rollStat;
      if (stat) {
        rollDicePlus(stat);
      }
    });
  });
  app.querySelectorAll('.action-total-cell').forEach((cell) => {
    cell.addEventListener('click', (e) => {
      if (cell.dataset.rollActionTotal !== 'true') return;
      e.preventDefault();
      e.stopPropagation();
      openActionTotalRollModal();
    });
  });
  app.querySelectorAll('[data-use-action]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const character = currentCharacter();
      if (!character || !canEditCurrent()) return;
      const costType = btn.dataset.useAction;
      const actionCheck = getRemainingActionInfo(character, costType);
      if (actionCheck.required && !actionCheck.available) {
        playWrongAnswerSound();
        if (OBR.isAvailable && OBR.notification?.show) {
          OBR.notification.show(`Aucune action ${actionCheck.label} restante (0).`, 'WARNING');
        }
        return;
      }
      if (consumeCharacterAction(character, costType)) {
        render();
      }
    });
  });
  if (pendingActionTotalRoll) {
    const closeActionTotalModal = () => {
      pendingActionTotalRoll = null;
      render();
    };
    const triggerActionTotalRoll = (targetTier) => {
      pendingActionTotalRoll = null;
      render();
      rollActionTotalFighting(targetTier);
    };
    app.querySelector('#action-total-roll-no-karma')?.addEventListener('click', () => triggerActionTotalRoll('standard'));
    app.querySelector('#action-total-roll-yellow-karma')?.addEventListener('click', () => triggerActionTotalRoll('yellow'));
    app.querySelector('#action-total-roll-cancel')?.addEventListener('click', closeActionTotalModal);
    app.querySelector('#action-total-roll-close')?.addEventListener('click', closeActionTotalModal);
    app.querySelector('#action-total-roll-backdrop')?.addEventListener('click', (event) => {
      if (event.target.id === 'action-total-roll-backdrop') closeActionTotalModal();
    });
  }
  app.querySelectorAll('[data-qa-universal-roll]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const name = btn.dataset.qaUniversalRoll;
      const targetTier = btn.dataset.targetTier || 'standard';
      const csLevel = parseInt(btn.dataset.csLevel) || 0;
      const intensityInput = app.querySelector('.qa-vs-intensity');
      const vsIntensity = btn.hasAttribute('data-qa-skill-roll')
        ? intensityInput?.value ?? ''
        : null;
      if (vsIntensity !== null && vsIntensity !== '' && !Number.isInteger(Number(vsIntensity))) {
        intensityInput?.setCustomValidity('Enter a whole number.');
        intensityInput?.reportValidity();
        return;
      }
      if (name) {
        const isWeaponAttack = btn.hasAttribute('data-qa-weapon-attack');
        const isSkillRoll = btn.hasAttribute('data-qa-skill-roll');
        const isSpellRoll = btn.hasAttribute('data-qa-spell-roll');
        const skillType = btn.dataset.qaSkillType || '';
        const isCounterStrike = isSkillRoll && isCounterStrikeSkillName(name);
        const isDefenseSkill = isSkillRoll && isDefensiveActionName(name, skillType);
        const character = currentCharacter();
        let tempCounterExpired = false;
        if (!isCounterStrike) {
          tempCounterExpired = expireTempCounterStrikeFreeAction(character);
        }
        const hasTempCounterStrikeFree = Boolean(isCounterStrike && character?.data?.tempCounterStrikeFreeAction);
        const useFreeBlock = isSkillRoll && quickAccessFreeBlock && isBlockSkillName(name);
        const useCombo = isWeaponAttack && quickAccessCombo;
        const useOpportunity = isWeaponAttack && !useCombo && quickAccessOpportunityAttack;
        const actionCostType = isWeaponAttack
          ? parseActionCostType('', { kind: 'weapon-attack', isOpportunityAttack: useOpportunity, isCombo: useCombo })
          : isSkillRoll
            ? parseActionCostType(btn.dataset.qaActionType || '', {
              kind: 'skill',
              name,
              skillType,
              isFreeBlock: useFreeBlock,
              hasTempCounterStrikeFree
            })
            : (btn.dataset.qaActionCost || null);
        const actionCheck = getRemainingActionInfo(character, actionCostType);
        if (actionCheck.required && !actionCheck.available) {
          if (tempCounterExpired) render();
          playWrongAnswerSound();
          if (OBR.isAvailable && OBR.notification?.show) {
            OBR.notification.show(`Aucune action ${actionCheck.label} restante (0).`, 'WARNING');
          }
          return;
        }
        const actionMeta = {
          kind: isWeaponAttack ? 'weapon-attack' : (isSpellRoll ? 'spell' : 'skill'),
          actionCostType,
          isDefense: isDefenseSkill,
          isCounterStrike
        };
        const statIsDependent = btn.dataset.statName?.trim().toLowerCase() === 'depend';
        const focusCostIsDependent = btn.dataset.focusCostDependent === 'true';
        if (statIsDependent || focusCostIsDependent) {
          pendingDependentSkillRoll = {
            kind: 'universal',
            name,
            targetTier,
            csLevel,
            touchBonus: parseInt(btn.dataset.touchBonus, 10) || 0,
            statIsDependent,
            statName: btn.dataset.statName,
            statValue: parseFloat(btn.dataset.statVal) || 0,
            focusCostIsDependent,
            actionCostType,
            actionMeta,
            useFreeBlock,
            consumesTempCounterStrikeFree: hasTempCounterStrikeFree,
            vsIntensity
          };
          render();
        } else {
          const statVal = parseFloat(btn.dataset.statVal) || 0;
          if (vsIntensity !== null) {
            quickAccessVsIntensity = '';
            if (intensityInput) intensityInput.value = '';
          }
          let rollName = name;
          let needsRender = tempCounterExpired;
          if (useCombo) {
            rollName = `${name} (Combo)`;
            quickAccessCombo = false;
            needsRender = true;
          } else if (useOpportunity) {
            rollName = `${name} (Attaque d'opportunité)`;
            quickAccessOpportunityAttack = false;
            needsRender = true;
          } else if (useFreeBlock) {
            rollName = `${name} (Free block)`;
            quickAccessFreeBlock = false;
            needsRender = true;
          }
          if (hasTempCounterStrikeFree && character?.data?.tempCounterStrikeFreeAction) {
            character.data.tempCounterStrikeFreeAction = false;
            needsRender = true;
          }
          if (consumeCharacterAction(character, actionCostType)) {
            needsRender = true;
          }
          if (isWeaponAttack && !useCombo && grantWeaponComboIfEligible(character)) {
            needsRender = true;
          }
          if (needsRender) render();
          rollUniversalCheck(rollName, statVal, targetTier, csLevel, vsIntensity, actionMeta);
        }
      }
    });
  });
  app.querySelector('.qa-vs-intensity')?.addEventListener('input', (event) => {
    const input = event.currentTarget;
    quickAccessVsIntensity = input.value;
    input.setCustomValidity(input.value !== '' && !Number.isInteger(Number(input.value)) ? 'Enter a whole number.' : '');
  });
  app.querySelectorAll('.qa-d100-mode').forEach((checkbox) => {
    checkbox.addEventListener('change', () => {
      quickAccessD100Mode = checkbox.checked ? checkbox.dataset.qaD100Mode || '' : '';
      render();
    });
  });
  app.querySelectorAll('.qa-opportunity-attack').forEach((checkbox) => {
    checkbox.addEventListener('change', () => {
      quickAccessOpportunityAttack = checkbox.checked;
      if (quickAccessOpportunityAttack) quickAccessCombo = false;
      render();
    });
  });
  app.querySelectorAll('.qa-free-block').forEach((checkbox) => {
    checkbox.addEventListener('change', () => {
      quickAccessFreeBlock = checkbox.checked;
      render();
    });
  });
  app.querySelectorAll('.qa-combo').forEach((checkbox) => {
    checkbox.addEventListener('change', () => {
      quickAccessCombo = checkbox.checked;
      if (quickAccessCombo) quickAccessOpportunityAttack = false;
      render();
    });
  });
  if (pendingDependentSkillRoll) {
    const closeModal = () => {
      pendingDependentSkillRoll = null;
      render();
    };
    const submitRoll = () => {
      const pendingRoll = pendingDependentSkillRoll;
      let statName = pendingRoll.statName;
      if (pendingRoll.statIsDependent) {
        statName = app.querySelector('#dependent-skill-roll-stat')?.value;
        if (!statName || !stats.includes(statName)) return;
      }
      let focusCost = null;
      if (pendingRoll.focusCostIsDependent) {
        const focusCostInput = app.querySelector('#dependent-skill-roll-focus-cost');
        const focusCostValue = focusCostInput?.value.trim() ?? '';
        focusCost = Number(focusCostValue);
        if (!focusCostValue || !Number.isInteger(focusCost) || focusCost < 0) {
          focusCostInput?.setCustomValidity('Enter a non-negative whole number.');
          focusCostInput?.reportValidity();
          return;
        }
        quickAccessDependentFocusCost = focusCost;
      }
      const character = currentCharacter();
      const statsMap = getCharacterStatsMap(character);
      const statValue = pendingRoll.statIsDependent
        ? parseFloat(character?.data?.stats?.[statName] ?? statsMap[statName]) || 0
        : pendingRoll.statValue;
      pendingDependentSkillRoll = null;
      if (pendingRoll.vsIntensity !== null) {
        quickAccessVsIntensity = '';
        const intensityInput = app.querySelector('.qa-vs-intensity');
        if (intensityInput) intensityInput.value = '';
      }
      if (focusCost !== null) render();
      if (pendingRoll.kind === 'effect') {
        const variables = getCustomRollVariableMap(character);
        const expression = translateFormula(pendingRoll.expression, variables) || pendingRoll.expression;
        rollFormulaEffect(pendingRoll.name, pendingRoll.tierLabel, expression);
      } else {
        const actionCheck = getRemainingActionInfo(character, pendingRoll.actionCostType);
        if (actionCheck.required && !actionCheck.available) {
          playWrongAnswerSound();
          if (OBR.isAvailable && OBR.notification?.show) {
            OBR.notification.show(`Aucune action ${actionCheck.label} restante (0).`, 'WARNING');
          }
          render();
          return;
        }
        let needsRender = false;
        if (pendingRoll.consumesTempCounterStrikeFree && character?.data?.tempCounterStrikeFreeAction) {
          character.data.tempCounterStrikeFreeAction = false;
          needsRender = true;
        }
        if (pendingRoll.useFreeBlock && quickAccessFreeBlock) {
          quickAccessFreeBlock = false;
          needsRender = true;
        }
        if (consumeCharacterAction(character, pendingRoll.actionCostType)) {
          needsRender = true;
        }
        if (needsRender) render();
        const baseRollName = pendingRoll.statIsDependent ? `${pendingRoll.name} (${statName})` : pendingRoll.name;
        const rollName = pendingRoll.useFreeBlock ? `${baseRollName} (Free block)` : baseRollName;
        rollUniversalCheck(rollName, statValue + pendingRoll.touchBonus, pendingRoll.targetTier, pendingRoll.csLevel, pendingRoll.vsIntensity, pendingRoll.actionMeta || null);
      }
    };
    app.querySelector('#dependent-skill-roll-submit')?.addEventListener('click', submitRoll);
    app.querySelector('#dependent-skill-roll-cancel')?.addEventListener('click', closeModal);
    app.querySelector('#dependent-skill-roll-close')?.addEventListener('click', closeModal);
    app.querySelector('#dependent-skill-roll-backdrop')?.addEventListener('click', (event) => {
      if (event.target.id === 'dependent-skill-roll-backdrop') closeModal();
    });
    app.querySelector('#dependent-skill-roll-stat')?.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') submitRoll();
      if (event.key === 'Escape') closeModal();
    });
    app.querySelector('#dependent-skill-roll-focus-cost')?.addEventListener('input', (event) => {
      event.currentTarget.setCustomValidity('');
    });
    app.querySelector('#dependent-skill-roll-focus-cost')?.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') submitRoll();
      if (event.key === 'Escape') closeModal();
    });
  }
  app.querySelectorAll('.rollable-qa-dmg').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const weaponName = btn.dataset.weaponName || 'Weapon';
      const dice = btn.dataset.dice || '1D10';
      const baseBonus = parseInt(btn.dataset.baseBonus) || 0;
      const baseModLabel = btn.dataset.modLabel || '';
      const modLabel = baseModLabel;
      const modBonus = parseInt(btn.dataset.modBonus) || 0;
      const parsedMultiplier = parseFloat(btn.dataset.multiplier);
      const multiplier = Number.isFinite(parsedMultiplier) && parsedMultiplier > 0 ? parsedMultiplier : 1;
      rollWeaponDamage(weaponName, dice, baseBonus, modLabel, modBonus, multiplier);
    });
  });
  app.querySelectorAll('.qa-weapon-select').forEach((select) => {
    select.addEventListener('change', async (e) => {
      e.preventDefault();
      e.stopPropagation();
      const slot = parseInt(select.dataset.qaSlot) || 0;
      const val = parseInt(select.value);
      const character = currentCharacter();
      if (character) {
        character.data.quickAccessWeaponSlot = val;
        character.data.quickAccessWeaponSlots = [val];
        await save();
        render();
      }
    });
  });
  app.querySelectorAll('.qa-skill-select').forEach((select) => {
    select.addEventListener('change', async (e) => {
      e.preventDefault();
      e.stopPropagation();
      const val = parseInt(select.value);
      const character = currentCharacter();
      if (character) {
        character.data.quickAccessSkillSlot = val;
        quickAccessDependentFocusCost = null;
        await save();
        render();
      }
    });
  });
  app.querySelectorAll('.qa-spell-select').forEach((select) => {
    select.addEventListener('change', async (e) => {
      e.preventDefault();
      e.stopPropagation();
      const val = parseInt(select.value);
      const character = currentCharacter();
      if (character) {
        character.data.quickAccessSpellSlot = val;
        await save();
        render();
      }
    });
  });
  app.querySelectorAll('.rollable-qa-effect').forEach((btn) => {
    btn.addEventListener('click', async (e) => {
      e.preventDefault();
      e.stopPropagation();
      const actionName = btn.dataset.qaEffectName || 'Action';
      const tierLabel = btn.dataset.qaTierLabel || 'Effect';
      const rawExpression = btn.dataset.qaEffectExpr || '';
      if (!rawExpression || rawExpression === '—') return;
      const hasDependentFocusCost = btn.dataset.qaSkillEffect === 'true';
      const expr = translateFormula(rawExpression, getCustomRollVariableMap(currentCharacter())) || rawExpression;
      if (expr && expr !== '—') {
        await rollFormulaEffect(actionName, tierLabel, expr);
        if (hasDependentFocusCost) {
          quickAccessDependentFocusCost = null;
          render();
        }
      }
    });
  });
  app.querySelector('#font-decrease-btn')?.addEventListener('click', () => {
    applyFontScale(currentFontScale - 0.1, true);
  });
  app.querySelector('#font-increase-btn')?.addEventListener('click', () => {
    applyFontScale(currentFontScale + 0.1, true);
  });
  app.querySelector('#font-scale-select')?.addEventListener('change', (e) => {
    const val = parseFloat(e.target.value);
    if (!isNaN(val)) {
      applyFontScale(val, true);
    }
  });
  app.querySelectorAll('[data-path]').forEach((input) => {
    const handleUpdate = () => {
      if (input.dataset.integer) {
        input.value = input.value.match(/^-?\d*/)?.[0] || '';
      }
      if (input.classList.contains('mana-pool-input')) {
        const lines = input.value.split('\n').map((line) => {
          const match = line.match(/^-?\d*/);
          return match ? match[0] : '';
        });
        input.value = lines.join('\n');
      }
      setPath(input.dataset.path, input.dataset.checkbox ? input.checked : input.value);
      const pathParts = input.dataset.path?.split('.');
      if (pathParts?.[0] === 'tables' && pathParts[1] === 'DM note') {
        const character = currentCharacter();
        if (character && user.role === 'GM') {
          setSharedDmNotes(character.data?.tables?.['DM note'], character.updatedAt || Date.now());
        }
      }
      if (activeTab === 'Currency') {
        updateCurrencyConversion();
      }
      if (activeTab === 'Skills' && pathParts?.[0] === 'tables' && pathParts[1] === 'Skills' && pathParts[3] === '1') {
        const row = input.closest('tr');
        row?.classList.remove('skill-type-hors-combat', 'skill-type-combat', 'skill-type-passive', 'skill-type-defense');
        const skillTypeClass = {
          'Hors-Combat': 'skill-type-hors-combat',
          Combat: 'skill-type-combat',
          Passive: 'skill-type-passive',
          Defense: 'skill-type-defense'
        }[input.value.trim()];
        if (skillTypeClass) row?.classList.add(skillTypeClass);
      }
      if (activeTab === 'Stats') {
        updateStatsCalculations();
      }
      const formulaCell = input.closest('.formula-cell');
      if (formulaCell) {
        const resultTextEl = formulaCell.querySelector('.formula-result-text');
        if (resultTextEl) {
          const character = currentCharacter();
          const statsMap = input.classList.contains('formula-autocomplete-input')
            ? getFormulaVariableMapForPath(character, input.dataset.path || '')
            : getCharacterStatsMap(character);
          const val = input.value;
          const hasVal = Boolean(val && val.trim());
          const translated = translateFormula(val, statsMap);
          resultTextEl.textContent = hasVal ? (translated || val) : '—';
          if (hasVal) {
            resultTextEl.classList.remove('formula-result-empty');
          } else {
            resultTextEl.classList.add('formula-result-empty');
          }
        }
      }
      queueSave(300);
    };
    input.addEventListener('input', handleUpdate);
    input.addEventListener('change', async () => {
      handleUpdate();
      if (input.dataset.specialisationLevel) {
        const pathParts = input.dataset.specialisationLevel.split('.');
        const row = getPath(pathParts.slice(0, -1).join('.'));
        if (row) {
          applySpecialisationLevel(row, input.value);
          await save();
          render();
        }
        return;
      }
      const pathParts = input.dataset.path?.split('.');
      if (pathParts?.[0] === 'tables' && pathParts[1] === 'Skills' && pathParts[3] === '5') {
        quickAccessDependentFocusCost = null;
        await save();
        render();
        return;
      }
      if (input.classList.contains('power-roll-select')) {
        await save();
        render();
        return;
      }
      queueSave(200);
    });
    input.addEventListener('blur', () => queueSave());
    input.addEventListener('keydown', async (event) => {
      if (input.classList.contains('formula-autocomplete-input')) {
        const dropdown = input.closest('.formula-cell')?.querySelector('.formula-autocomplete');
        const suggestions = Array.from(dropdown?.querySelectorAll('.custom-roll-suggestion') || []);
        if (dropdown?.classList.contains('is-open') && suggestions.length) {
          let activeIndex = Number(dropdown.dataset.activeIndex) || 0;
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            activeIndex = (activeIndex + (event.key === 'ArrowDown' ? 1 : -1) + suggestions.length) % suggestions.length;
            dropdown.dataset.activeIndex = String(activeIndex);
            suggestions.forEach((suggestion, index) => {
              const isActive = index === activeIndex;
              suggestion.classList.toggle('is-active', isActive);
              suggestion.setAttribute('aria-selected', String(isActive));
            });
            return;
          }
          if (event.key === 'Enter' || event.key === 'Tab') {
            event.preventDefault();
            suggestions[activeIndex]?.click();
            return;
          }
          if (event.key === 'Escape') {
            event.preventDefault();
            dropdown.replaceChildren();
            dropdown.classList.remove('is-open');
            return;
          }
        }
      }
      if (event.key === 'Enter' && !event.shiftKey) {
        event.preventDefault();
        setPath(input.dataset.path, input.value);
        if (activeTab === 'Stats') {
          updateStatsCalculations();
        }
        queueSave(200);

        const allInputs = Array.from(app.querySelectorAll('.sheet-body [data-path]'));
        const currentIndex = allInputs.indexOf(input);

        if (currentIndex !== -1 && currentIndex + 1 < allInputs.length) {
          const next = allInputs[currentIndex + 1];
          next.focus();
          next.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
          next.select?.();
        } else if (activeTab === 'Unique Power') {
          const character = currentCharacter();
          if (character && canEditCurrent()) {
            const themes = getPowerThemes(character);
            const pathParts = input.dataset.path?.split('.') || [];
            const themeIdx = parseInt(pathParts[1]) || 0;
            if (themes[themeIdx]) {
              themes[themeIdx].powers ??= [];
              const newPIdx = themes[themeIdx].powers.length;
              themes[themeIdx].powers.push({ name: '', description: '', roll: 'No Roll', damage: '', cost: '', charges: '' });
              await save();
              const targetPath = `powerThemes.${themeIdx}.powers.${newPIdx}.name`;
              render(targetPath, true);
            }
          }
        } else if (tables[activeTab]) {
          const character = currentCharacter();
          if (character && canEditCurrent()) {
            character.data.tables ??= {};
            if (!character.data.tables[activeTab] || !Array.isArray(character.data.tables[activeTab])) {
              const stored = character.data.tables[activeTab];
              character.data.tables[activeTab] = Array.isArray(stored)
                ? stored
                : stored && typeof stored === 'object'
                  ? Object.keys(stored).sort((a, b) => Number(a) - Number(b)).map((k) => stored[k])
                  : Array.from({ length: ['Note du joueur', 'DM note'].includes(activeTab) ? 1 : DEFAULT_TABLE_ROWS }, () => ({}));
            }
            const newRowIndex = character.data.tables[activeTab].length;
            character.data.tables[activeTab].push({});
            if (activeTab === 'DM note') {
              setSharedDmNotes(character.data.tables[activeTab], Date.now());
            }
            await save();
            const targetPath = `tables.${activeTab}.${newRowIndex}.0`;
            render(targetPath, true);
          }
        }
      }
    });
  });
  app.querySelectorAll('[data-special-effect-path]').forEach((input) => {
    const updateEffect = () => {
      const rowPath = input.dataset.specialEffectPath.split('.').slice(0, -1).join('.');
      const row = getPath(rowPath);
      if (!row) return;
      if (!Array.isArray(row[4])) row[4] = [row[4] || ''];
      row[4][Number(input.dataset.specialEffectIndex)] = input.value;
      const character = currentCharacter();
      if (character) character.updatedAt = Date.now();
      state.updatedAt = Date.now();
      queueSave();
    };
    input.addEventListener('input', updateEffect);
    input.addEventListener('blur', updateEffect);
  });
  bindArmorRuneInputs(app);
  app.querySelectorAll('[data-armor-quality]').forEach((input) => {
    const handleQualityChange = () => {
      const rowIndex = input.dataset.armorQuality;
      const row = getPath(`tables.Armor.${rowIndex}`);
      if (!row) return;
      const qualityVal = parseInt(input.value, 10) || 0;
      const slotsCount = Math.max(0, Math.floor(qualityVal / 10));
      row[4] = String(slotsCount);
      if (!Array.isArray(row[5])) {
        row[5] = typeof row[5] === 'string' && row[5] ? [row[5]] : [];
      }
      const slotsDisplay = app.querySelector(`[data-armor-runes-slots-display="${rowIndex}"]`);
      if (slotsDisplay) {
        slotsDisplay.textContent = String(slotsCount);
      }
      const container = app.querySelector(`[data-armor-runes-container="${rowIndex}"]`);
      if (container) {
        const runePath = `tables.Armor.${rowIndex}.5`;
        container.outerHTML = armorRunesInputs(runePath, row[5], slotsCount, rowIndex);
        const newContainer = app.querySelector(`[data-armor-runes-container="${rowIndex}"]`);
        if (newContainer) {
          bindArmorRuneInputs(newContainer);
        }
      }
      const character = currentCharacter();
      if (character) character.updatedAt = Date.now();
      state.updatedAt = Date.now();
      queueSave(200);
    };
    input.addEventListener('input', handleQualityChange);
    input.addEventListener('change', handleQualityChange);
  });
  const nameInput = app.querySelector('#sheet-name-input');
  if (nameInput) {
    nameInput.addEventListener('input', (event) => {
      const character = currentCharacter();
      if (character) {
        character.name = event.target.value;
        character.updatedAt = Date.now();
        state.updatedAt = Date.now();
        const select = app.querySelector('#character-select');
        const activeOption = select?.querySelector(`option[value="${activeCharacterId}"]`);
        if (activeOption) {
          activeOption.textContent = character.name || 'Unnamed Character';
        }
      }
    });
    nameInput.addEventListener('blur', async () => {
      const character = currentCharacter();
      if (character) {
        character.name = nameInput.value.trim() || 'Unnamed Character';
        character.updatedAt = Date.now();
        state.updatedAt = Date.now();
        await save();
        render();
      }
    });
    nameInput.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        nameInput.blur();
      }
    });
  }
  app.querySelector('#character-select')?.addEventListener('change', (event) => {
    if (user.role !== 'GM') return;
    activeCharacterId = event.target.value;
    try {
      localStorage.setItem('terranova.activeCharId', activeCharacterId);
    } catch (e) {}
    render();
  });
  app.querySelector('#player-character-select')?.addEventListener('change', (event) => {
    const val = event.target.value;
    const myChars = getAssignedCharacters(user.id);
    if (myChars.some(([id]) => id === val)) {
      activeCharacterId = val;
      try {
        localStorage.setItem('terranova.activeCharId', activeCharacterId);
      } catch (e) {}
      render();
    }
  });
  app.querySelector('#new-character')?.addEventListener('click', async () => {
    if (user.role !== 'GM') return;
    activeCharacterId = crypto.randomUUID();
    state.characters[activeCharacterId] = blankCharacter(`Character ${Object.keys(state.characters).length + 1}`);
    syncDmNoteRows(state.characters, sharedDmNoteRows);
    state.updatedAt = Date.now();
    render();
    await save();
  });
  app.querySelector('#delete-character')?.addEventListener('click', async () => {
    if (user.role !== 'GM') return;
    const character = currentCharacter();
    if (!character || !activeCharacterId) return;

    const charName = character.name || 'this character sheet';
    const confirmed = window.confirm(`Are you sure you want to delete "${charName}"? This action will permanently remove it from Render cloud storage.`);
    if (!confirmed) return;

    const deletedId = activeCharacterId;
    delete state.characters[deletedId];
    state.updatedAt = Date.now();

    const newAssignments = {};
    Object.entries(state.characters).forEach(([cId, c]) => {
      if (c.ownerId) {
        newAssignments[c.ownerId] ??= [];
        if (!newAssignments[c.ownerId].includes(cId)) {
          newAssignments[c.ownerId].push(cId);
        }
      }
    });
    state.assignments = newAssignments;

    const remaining = getSortedDmCharacterEntries();
    if (remaining.length === 0) {
      activeCharacterId = crypto.randomUUID();
      state.characters[activeCharacterId] = blankCharacter('Character 1');
      syncDmNoteRows(state.characters, sharedDmNoteRows);
    } else {
      activeCharacterId = remaining[0][0];
    }

    await deleteCloudCharacter(deletedId);
    await save();
    render();
  });

  app.querySelector('#export-backup-btn')?.addEventListener('click', () => {
    try {
      const dataStr = 'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(state, null, 2));
      const dateStr = new Date().toISOString().slice(0, 10);
      const downloadAnchor = document.createElement('a');
      downloadAnchor.setAttribute('href', dataStr);
      downloadAnchor.setAttribute('download', `terranova-characters-backup-${dateStr}.json`);
      document.body.appendChild(downloadAnchor);
      downloadAnchor.click();
      downloadAnchor.remove();
    } catch (err) {
      window.open(`${CLOUD_API_BASE}/api/export`, '_blank');
    }
  });

  const importInput = app.querySelector('#import-backup-input');
  app.querySelector('#import-backup-btn')?.addEventListener('click', () => {
    importInput?.click();
  });

  if (importInput) {
    importInput.addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = async (event) => {
        try {
          const parsed = JSON.parse(event.target.result);
          if (parsed && typeof parsed === 'object' && parsed.characters) {
            const count = Object.keys(parsed.characters).length;
            if (window.confirm(`Import backup containing ${count} character sheets? This will merge with and update your cloud character sheets.`)) {
              state = mergeStates(state, parsed);
              initializeSharedDmNotesFromCharacters();
              state.updatedAt = Date.now();
              await save();
              render();
              alert(`Successfully imported ${count} character sheets and saved to Render cloud!`);
            }
          } else {
            alert('Invalid backup JSON format: Missing character data.');
          }
        } catch (err) {
          alert('Failed to parse backup file: ' + err.message);
        }
      };
      reader.readAsText(file);
    });
  }
  app.querySelector('#owner-select')?.addEventListener('change', async (event) => {
    if (user.role !== 'GM') return;
    const character = currentCharacter();
    if (character) {
      const selectedId = event.target.value || null;
      character.ownerId = selectedId;
      if (selectedId) {
        const assignable = getAssignablePlayers(character);
        const selectedPlayer = assignable.find((p) => p.id === selectedId);
        character.ownerName = selectedPlayer?.name || (selectedId === user.id ? user.name : '');
        registerKnownPlayer(selectedId, character.ownerName, selectedPlayer?.role || (selectedId === user.id ? user.role : 'PLAYER'));
      } else {
        character.ownerName = '';
      }
      character.updatedAt = Date.now();
      state.updatedAt = Date.now();
      const newAssignments = {};
      Object.entries(state.characters).forEach(([cId, c]) => {
        if (c.ownerId) {
          newAssignments[c.ownerId] ??= [];
          if (!newAssignments[c.ownerId].includes(cId)) {
            newAssignments[c.ownerId].push(cId);
          }
        }
      });
      state.assignments = newAssignments;
      await save();
      render();
    }
  });
  app.querySelectorAll('[data-add-row]').forEach((button) => button.addEventListener('click', async (event) => {
    event.preventDefault();
    const character = currentCharacter();
    if (!character || !canEditCurrent()) return;
    const name = button.dataset.addRow;
    activeTab = name;
    character.data.tables ??= {};
    if (!character.data.tables[name] || !Array.isArray(character.data.tables[name])) {
      const stored = character.data.tables[name];
      character.data.tables[name] = Array.isArray(stored)
        ? stored
        : stored && typeof stored === 'object'
          ? Object.keys(stored).sort((a, b) => Number(a) - Number(b)).map((k) => stored[k])
          : Array.from({ length: ['Note du joueur', 'DM note'].includes(name) ? 1 : DEFAULT_TABLE_ROWS }, () => ({}));
    }
    const newRowIndex = character.data.tables[name].length;
    character.data.tables[name].push({});
    if (name === 'DM note') {
      setSharedDmNotes(character.data.tables[name], Date.now());
    }
    character.updatedAt = Date.now();
    state.updatedAt = Date.now();
    await save();
    const targetPath = `tables.${name}.${newRowIndex}.0`;
    render(targetPath, true);
  }));
  const copyTextUsingExecCommand = (text) => {
    const textArea = document.createElement('textarea');
    textArea.value = text;
    textArea.setAttribute('readonly', '');
    textArea.style.position = 'fixed';
    textArea.style.top = '0';
    textArea.style.left = '-9999px';
    document.body.appendChild(textArea);
    let copied = false;
    try {
      textArea.select();
      textArea.setSelectionRange(0, text.length);
      copied = document.execCommand('copy');
    } finally {
      textArea.remove();
    }
    if (!copied) throw new Error('Legacy clipboard copy command was rejected.');
  };
  const parseClipboardRow = (text) => {
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch (error) {
      if (!text.includes('\t')) throw error;
      return text.replace(/\r?\n$/, '').split('\t');
    }
    if (Array.isArray(parsed) || (parsed && typeof parsed === 'object')) return parsed;
    if (text.includes('\t')) return text.replace(/\r?\n$/, '').split('\t');
    throw new Error('Clipboard content does not contain a row.');
  };

  app.querySelectorAll('[data-copy-table-row]').forEach((button) => button.addEventListener('click', async (event) => {
    event.preventDefault();
    event.stopPropagation();
    const tableName = button.dataset.copyTableRow;
    const rowIndex = Number(button.dataset.rowIndex);
    const storedRows = currentCharacter()?.data?.tables?.[tableName];
    const rows = Array.isArray(storedRows)
      ? storedRows
      : storedRows && typeof storedRows === 'object'
        ? Object.keys(storedRows).sort((a, b) => Number(a) - Number(b)).map((key) => storedRows[key])
        : [];
    const row = Number.isInteger(rowIndex) ? rows[rowIndex] : undefined;
    if (!row || typeof row !== 'object') {
      alert('Impossible de copier cette ligne.');
      return;
    }

    const clipboardText = JSON.stringify(row);
    copiedTableRowText = clipboardText;
    copiedTableRowTable = tableName;
    let clipboardApiError;
    try {
      if (!window.navigator.clipboard?.writeText) {
        throw new Error('Clipboard write access is unavailable.');
      }
      await window.navigator.clipboard.writeText(clipboardText);
      return;
    } catch (error) {
      clipboardApiError = error;
    }
    try {
      copyTextUsingExecCommand(clipboardText);
    } catch (fallbackError) {
      console.error('Clipboard API and fallback copy both failed:', { clipboardApiError, fallbackError });
      alert('Le navigateur bloque la copie système. Paste dans l’application reste disponible.');
    }
  }));
  app.querySelectorAll('[data-paste-table-row]').forEach((button) => button.addEventListener('click', async (event) => {
    event.preventDefault();
    event.stopPropagation();
    const character = currentCharacter();
    if (!character || !canEditCurrent()) return;

    const tableName = button.dataset.pasteTableRow;
    let importedRow;
    let clipboardReadError;
    let clipboardParseError;
    let clipboardText;
    try {
      if (!window.navigator.clipboard?.readText) {
        throw new Error('Clipboard read access is unavailable.');
      }
      clipboardText = await window.navigator.clipboard.readText();
    } catch (error) {
      clipboardReadError = error;
    }
    if (clipboardText !== undefined) {
      try {
        importedRow = parseClipboardRow(clipboardText);
      } catch (error) {
        clipboardParseError = error;
      }
    }
    if (importedRow === undefined && copiedTableRowTable === tableName && copiedTableRowText) {
      try {
        importedRow = JSON.parse(copiedTableRowText);
      } catch (error) {
        console.error('Failed to restore the copied row from the in-app clipboard:', error);
      }
    }
    if (importedRow === undefined) {
      console.error('Failed to read a Skills/Spell row from the clipboard:', { clipboardReadError, clipboardParseError });
      alert('Le presse-papiers est inaccessible ou ne contient pas une ligne copiable. Copiez d’abord une ligne avec Copy.');
      return;
    }

    const rowIndex = Number(button.dataset.rowIndex);
    const rows = character.data.tables?.[tableName];
    if (!Array.isArray(rows) || !Number.isInteger(rowIndex) || !rows[rowIndex]) {
      alert('Impossible de coller dans cette ligne.');
      return;
    }
    rows[rowIndex] = importedRow;
    character.updatedAt = Date.now();
    state.updatedAt = Date.now();
    await save();
    render();
  }));
  app.querySelectorAll('[data-delete-row]').forEach((button) => button.addEventListener('click', async (event) => {
    event.preventDefault();
    const character = currentCharacter();
    if (!character || !canEditCurrent()) return;
    const name = button.dataset.deleteRow;
    const rowIndex = Number(button.dataset.rowIndex);
    const rows = character.data.tables[name];
    if (!Array.isArray(rows) || !Number.isInteger(rowIndex)) return;
    rows.splice(rowIndex, 1);
    if (name === 'DM note') {
      setSharedDmNotes(rows, Date.now());
    }
    character.updatedAt = Date.now();
    state.updatedAt = Date.now();
    await save();
    render();
  }));
  app.querySelector('#add-custom-roll')?.addEventListener('click', async () => {
    const character = currentCharacter();
    if (!character || !canEditCurrent()) return;
    character.data.customRolls ??= [];
    const newIndex = character.data.customRolls.length;
    character.data.customRolls.push({ name: '', formula: '' });
    character.updatedAt = Date.now();
    state.updatedAt = Date.now();
    await save();
    render(`customRolls.${newIndex}.name`, true);
  });
  app.querySelectorAll('[data-delete-custom-roll]').forEach((button) => button.addEventListener('click', async () => {
    const character = currentCharacter();
    const index = Number(button.dataset.deleteCustomRoll);
    if (!character || !canEditCurrent() || !Array.isArray(character.data.customRolls) || !Number.isInteger(index)) return;
    character.data.customRolls.splice(index, 1);
    character.updatedAt = Date.now();
    state.updatedAt = Date.now();
    await save();
    render();
  }));
  app.querySelectorAll('[data-custom-roll]').forEach((button) => button.addEventListener('click', async () => {
    const character = currentCharacter();
    const roll = character?.data?.customRolls?.[Number(button.dataset.customRoll)];
    const formula = String(roll?.formula ?? '').trim();
    const variables = getCustomRollVariableMap(character);
    const resolvedFormula = translateFormula(formula, variables);
    const parsed = parseDiceAndModifiers(resolvedFormula);
    const error = button.closest('.custom-roll-card')?.querySelector('.custom-roll-error');
    if (!formula || !parsed || (!parsed.hasDice && !parsed.isNumeric)) {
      if (error) error.textContent = formula ? 'Formula did not resolve to a number or dice roll. Check the variable names.' : 'Enter a formula before rolling.';
      return;
    }
    if (error) error.textContent = '';
    await rollFormulaEffect(String(roll?.name || 'Custom Roll'), 'Roll', resolvedFormula);
  }));
  app.querySelectorAll('.formula-autocomplete-input').forEach((input) => {
    input.addEventListener('input', () => updateFormulaAutocomplete(input));
    input.addEventListener('click', () => updateFormulaAutocomplete(input));
    input.addEventListener('keyup', () => updateFormulaAutocomplete(input));
    input.addEventListener('blur', () => {
      const dropdown = input.closest('.formula-cell')?.querySelector('.formula-autocomplete');
      setTimeout(() => {
        dropdown?.replaceChildren();
        dropdown?.classList.remove('is-open');
      }, 100);
    });
  });

  app.querySelector('#add-mana-pool-btn')?.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    openAddManaPoolModal();
  });

  if (isAddManaPoolModalOpen) {
    const modalInput = app.querySelector('#mana-pool-modal-color-input');
    const colorPicker = app.querySelector('#mana-pool-modal-color-picker');

    app.querySelector('#mana-pool-modal-close-btn')?.addEventListener('click', closeAddManaPoolModal);
    app.querySelector('#mana-pool-modal-cancel-btn')?.addEventListener('click', closeAddManaPoolModal);
    app.querySelector('#mana-pool-modal-backdrop')?.addEventListener('click', (e) => {
      if (e.target.id === 'mana-pool-modal-backdrop') {
        closeAddManaPoolModal();
      }
    });

    app.querySelectorAll('[data-mp-preset-color]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const c = btn.dataset.mpPresetColor;
        if (modalInput) modalInput.value = c;
        if (colorPicker) colorPicker.value = c;
      });
    });

    colorPicker?.addEventListener('input', (e) => {
      if (modalInput) modalInput.value = e.target.value;
    });

    const submitModal = () => {
      const val = modalInput?.value || 'purple';
      createCustomManaPool(val);
    };

    app.querySelector('#mana-pool-modal-confirm-btn')?.addEventListener('click', submitModal);
    modalInput?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        submitModal();
      } else if (e.key === 'Escape') {
        closeAddManaPoolModal();
      }
    });
    modalInput?.focus();
    modalInput?.select();
  }

  app.querySelectorAll('[data-delete-custom-mp]').forEach((button) => button.addEventListener('click', async (event) => {
    event.preventDefault();
    event.stopPropagation();
    const character = currentCharacter();
    if (!character || !canEditCurrent()) return;
    const idx = Number(button.dataset.deleteCustomMp);
    const pools = character.data.customManaPools;
    if (!Array.isArray(pools) || isNaN(idx) || !pools[idx]) return;
    const poolName = pools[idx].name || 'Mana Pool';
    if (window.confirm(`Delete "${poolName}"?`)) {
      pools.splice(idx, 1);
      character.updatedAt = Date.now();
      state.updatedAt = Date.now();
      await save();
      render();
    }
  }));

  app.querySelector('#clear-initiative-btn')?.addEventListener('click', () => {
    if (user.role !== 'GM') return;
    if (window.confirm('Are you sure you want to clear all initiative scores?')) {
      state.initiativeTracker = {};
      queueSave(200);
      render();
    }
  });
  app.querySelector('#clear-rolls-btn')?.addEventListener('click', () => {
    if (user.role !== 'GM') return;
    if (window.confirm('Are you sure you want to clear the roll history?')) {
      state.rollHistory = [];
      queueSave(200);
      render();
    }
  });
  app.querySelector('#roll-unassigned-ini-btn')?.addEventListener('click', () => {
    if (user.role !== 'GM') return;
    rollAllUnassignedInitiative('First round');
  });
  app.querySelector('#roll-unassigned-next-ini-btn')?.addEventListener('click', () => {
    if (user.role !== 'GM') return;
    rollAllUnassignedInitiative('Next Rounds');
  });
  app.querySelector('#all-npcs-enter-combat-btn')?.addEventListener('click', async () => {
    if (user.role !== 'GM') return;
    Object.entries(state.characters).forEach(([id, c]) => {
      if (!c.ownerId && (!state.assignments || !state.assignments[c.ownerId])) {
        c.data ??= {};
        c.data.inCombat = true;
      }
    });
    await save();
    render();
  });
  app.querySelector('#all-npcs-leave-combat-btn')?.addEventListener('click', async () => {
    if (user.role !== 'GM') return;
    Object.entries(state.characters).forEach(([id, c]) => {
      if (!c.ownerId && (!state.assignments || !state.assignments[c.ownerId])) {
        c.data ??= {};
        c.data.inCombat = false;
        if (state.initiativeTracker?.[id]) {
          delete state.initiativeTracker[id];
        }
      }
    });
    await save();
    render();
  });
  app.querySelectorAll('[data-ini-toggle-combat]').forEach((btn) => {
    btn.addEventListener('click', async (e) => {
      if (user.role !== 'GM') return;
      e.preventDefault();
      e.stopPropagation();
      const charId = btn.dataset.iniToggleCombat;
      if (!charId) return;
      const character = state.characters[charId];
      if (character) {
        character.data ??= {};
        const currentStatus = character.data.inCombat !== false;
        character.data.inCombat = !currentStatus;
        if (character.data.inCombat === false && state.initiativeTracker?.[charId]) {
          delete state.initiativeTracker[charId];
        }
        await save();
        render();
      } else if (state.initiativeTracker?.[charId]) {
        const tVal = state.initiativeTracker[charId];
        tVal.inCombat = !(tVal.inCombat !== false);
        if (tVal.inCombat === false) {
          delete state.initiativeTracker[charId];
        }
        await save();
        render();
      }
    });
  });
  app.querySelectorAll('[data-ini-roll-char]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      if (user.role !== 'GM') return;
      e.preventDefault();
      e.stopPropagation();
      const charId = btn.dataset.iniRollChar;
      const label = btn.dataset.iniLabel || 'Initiative';
      const bonus = parseInt(btn.dataset.iniBonus) || 0;
      if (charId) {
        rollInitiativeForCharacter(charId, label, bonus);
      }
    });
  });
  app.querySelectorAll('[data-ini-clear-char]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      if (user.role !== 'GM') return;
      e.preventDefault();
      e.stopPropagation();
      const charId = btn.dataset.iniClearChar;
      if (charId && state.initiativeTracker) {
        delete state.initiativeTracker[charId];
        queueSave(200);
        render();
      }
    });
  });
  app.querySelectorAll('[data-ini-set-score]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      if (user.role !== 'GM') return;
      e.preventDefault();
      e.stopPropagation();
      const charId = btn.dataset.iniSetScore;
      const charName = btn.dataset.charName || 'Character';
      const current = state.initiativeTracker?.[charId]?.total ?? '';
      const inputVal = window.prompt(`Set initiative score for ${charName}:`, current);
      if (inputVal !== null) {
        const num = parseInt(inputVal);
        if (!isNaN(num)) {
          recordInitiative(charId, charName, 'Manual', null, 'Manual', 0, num, num);
          render();
        }
      }
    });
  });
  app.querySelectorAll('[data-roll-filter]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      rollFilter = btn.dataset.rollFilter || 'all';
      render();
    });
  });

  const imgContainer = app.querySelector('#character-image-container');
  const cornerHandle = app.querySelector('#image-corner-handle');
  const infoLayout = app.querySelector('.info-layout');
  const removeBtn = app.querySelector('#remove-image-btn');

  app.querySelector('#owlbear-asset-btn')?.addEventListener('click', (e) => {
    e.stopPropagation();
    chooseOwlbearAsset();
  });
  app.querySelector('#image-url-btn')?.addEventListener('click', (e) => {
    e.stopPropagation();
    promptImageUrl();
  });
  app.querySelector('#add-xp-btn')?.addEventListener('click', (e) => {
    e.stopPropagation();
    openAddXpModal();
  });

  if (isAddXpModalOpen) {
    const input = app.querySelector('#xp-modal-amount-input');
    const submitBtn = app.querySelector('#xp-modal-submit-btn');
    const cancelBtn = app.querySelector('#xp-modal-cancel-btn');
    const closeBtn = app.querySelector('#xp-modal-close-btn');
    const backdrop = app.querySelector('#xp-modal-backdrop');

    const handleModalSubmit = () => {
      const valStr = input?.value?.trim() || '';
      let val = evaluateSafeMath(valStr);
      if (val === null) {
        const parsed = parseInt(valStr.replace(/^\+/, ''), 10);
        if (!isNaN(parsed)) val = parsed;
      }
      if (val === null || isNaN(val) || !isFinite(val)) {
        input?.focus();
        return;
      }
      applyAddExperience(val);
    };

    submitBtn?.addEventListener('click', handleModalSubmit);
    cancelBtn?.addEventListener('click', closeAddXpModal);
    closeBtn?.addEventListener('click', closeAddXpModal);

    backdrop?.addEventListener('click', (e) => {
      if (e.target === backdrop) {
        closeAddXpModal();
      }
    });

    app.querySelectorAll('[data-xp-preset]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const presetVal = parseInt(btn.dataset.xpPreset, 10);
        if (!isNaN(presetVal) && input) {
          const currentInputVal = parseInt(input.value, 10) || 0;
          input.value = currentInputVal ? currentInputVal + presetVal : presetVal;
          input.focus();
        }
      });
    });

    input?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        handleModalSubmit();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        closeAddXpModal();
      }
    });

    requestAnimationFrame(() => {
      input?.focus();
      input?.select?.();
    });
  }

  app.querySelector('#import-sheet-btn')?.addEventListener('click', (e) => {
    e.stopPropagation();
    openImportSheetModal();
  });

  if (isImportSheetModalOpen) {
    const gsheetInput = app.querySelector('#gsheet-url-input');
    const gsheetSubmitBtn = app.querySelector('#gsheet-submit-btn');
    const xlsxBrowseBtn = app.querySelector('#xlsx-browse-btn');
    const xlsxFileInput = app.querySelector('#xlsx-file-input');
    const xlsxDropzone = app.querySelector('#xlsx-dropzone');
    const closeBtn = app.querySelector('#import-sheet-close-btn');
    const cancelBtn = app.querySelector('#import-sheet-cancel-btn');
    const backdrop = app.querySelector('#import-sheet-modal-backdrop');

    closeBtn?.addEventListener('click', closeImportSheetModal);
    cancelBtn?.addEventListener('click', closeImportSheetModal);

    backdrop?.addEventListener('click', (e) => {
      if (e.target === backdrop && !isImportingSheet) {
        closeImportSheetModal();
      }
    });

    const triggerGSheetImport = async () => {
      if (isImportingSheet) return;
      const url = gsheetInput?.value?.trim();
      if (!url) {
        importSheetStatus = { type: 'error', message: 'Veuillez coller un lien Google Sheets valide.' };
        render();
        return;
      }
      const fillBlanksOnly = app.querySelector('#fill-blanks-only-checkbox')?.checked ?? true;
      try {
        isImportingSheet = true;
        importSheetStatus = { type: 'loading', message: 'Téléchargement de la feuille Google Sheets...' };
        render();

        const buffer = await fetchSheetDataFromUrl(url);
        await handleImportSpreadsheetData(buffer, fillBlanksOnly);
      } catch (err) {
        console.error('GSheet import error:', err);
        isImportingSheet = false;
        importSheetStatus = { type: 'error', message: err.message };
        render();
      }
    };

    gsheetSubmitBtn?.addEventListener('click', triggerGSheetImport);
    gsheetInput?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        triggerGSheetImport();
      } else if (e.key === 'Escape' && !isImportingSheet) {
        e.preventDefault();
        closeImportSheetModal();
      }
    });

    xlsxBrowseBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      xlsxFileInput?.click();
    });

    xlsxFileInput?.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file || isImportingSheet) return;
      const fillBlanksOnly = app.querySelector('#fill-blanks-only-checkbox')?.checked ?? true;
      try {
        isImportingSheet = true;
        importSheetStatus = { type: 'loading', message: `Lecture du fichier ${file.name}...` };
        render();

        const buffer = await file.arrayBuffer();
        await handleImportSpreadsheetData(buffer, fillBlanksOnly);
      } catch (err) {
        console.error('XLSX import error:', err);
        isImportingSheet = false;
        importSheetStatus = { type: 'error', message: err.message };
        render();
      }
    });

    if (xlsxDropzone) {
      xlsxDropzone.addEventListener('click', (e) => {
        if (e.target !== xlsxBrowseBtn && !isImportingSheet) {
          xlsxFileInput?.click();
        }
      });
      xlsxDropzone.addEventListener('dragover', (e) => {
        e.preventDefault();
        if (!isImportingSheet) xlsxDropzone.classList.add('dragover');
      });
      xlsxDropzone.addEventListener('dragleave', (e) => {
        e.preventDefault();
        xlsxDropzone.classList.remove('dragover');
      });
      xlsxDropzone.addEventListener('drop', async (e) => {
        e.preventDefault();
        xlsxDropzone.classList.remove('dragover');
        if (isImportingSheet) return;
        const file = e.dataTransfer?.files?.[0];
        if (!file) return;
        const fillBlanksOnly = app.querySelector('#fill-blanks-only-checkbox')?.checked ?? true;
        try {
          isImportingSheet = true;
          importSheetStatus = { type: 'loading', message: `Lecture du fichier ${file.name}...` };
          render();

          const buffer = await file.arrayBuffer();
          await handleImportSpreadsheetData(buffer, fillBlanksOnly);
        } catch (err) {
          console.error('XLSX drop error:', err);
          isImportingSheet = false;
          importSheetStatus = { type: 'error', message: err.message };
          render();
        }
      });
    }

    requestAnimationFrame(() => {
      gsheetInput?.focus();
    });
  }

  if (imgContainer) {
    imgContainer.addEventListener('click', (e) => {
      if (e.target.closest('button') || e.target.closest('#image-corner-handle')) return;
      if (!currentCharacter()?.data.image) {
        if (OBR.isAvailable) {
          chooseOwlbearAsset();
        } else {
          promptImageUrl();
        }
      }
    });
  }

  if (cornerHandle && imgContainer && infoLayout) {
    cornerHandle.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      e.preventDefault();
      e.stopPropagation();

      try {
        cornerHandle.setPointerCapture(e.pointerId);
      } catch (err) {}

      const startScreenX = typeof e.screenX === 'number' && e.screenX !== 0 ? e.screenX : e.clientX;
      const startScreenY = typeof e.screenY === 'number' && e.screenY !== 0 ? e.screenY : e.clientY;
      const startWidth = imgContainer.offsetWidth;
      const startHeight = imgContainer.offsetHeight;
      let currentWidth = startWidth;
      let currentHeight = startHeight;

      cornerHandle.classList.add('resizing');
      const prevCursor = document.body.style.cursor;
      document.body.style.cursor = 'nwse-resize';
      document.body.style.userSelect = 'none';

      const onPointerMove = (moveEvent) => {
        const currScreenX = typeof moveEvent.screenX === 'number' && moveEvent.screenX !== 0 ? moveEvent.screenX : moveEvent.clientX;
        const currScreenY = typeof moveEvent.screenY === 'number' && moveEvent.screenY !== 0 ? moveEvent.screenY : moveEvent.clientY;
        const deltaX = currScreenX - startScreenX;
        const deltaY = currScreenY - startScreenY;

        currentWidth = Math.max(180, Math.min(850, Math.round(startWidth + deltaX)));
        currentHeight = Math.max(180, Math.min(1200, Math.round(startHeight + deltaY)));
        infoLayout.style.setProperty('--portrait-width', `${currentWidth}px`);
        infoLayout.style.setProperty('--portrait-height', `${currentHeight}px`);
      };

      const onPointerUp = (upEvent) => {
        try {
          if (cornerHandle.hasPointerCapture(upEvent.pointerId)) {
            cornerHandle.releasePointerCapture(upEvent.pointerId);
          }
        } catch (err) {}

        cornerHandle.removeEventListener('pointermove', onPointerMove);
        cornerHandle.removeEventListener('pointerup', onPointerUp);
        cornerHandle.removeEventListener('pointercancel', onPointerUp);

        cornerHandle.classList.remove('resizing');
        document.body.style.cursor = prevCursor;
        document.body.style.userSelect = '';

        const character = currentCharacter();
        if (character) {
          character.data.imageSettings = {
            width: currentWidth,
            height: currentHeight
          };
          queueSave(300);
        }
      };

      cornerHandle.addEventListener('pointermove', onPointerMove);
      cornerHandle.addEventListener('pointerup', onPointerUp);
      cornerHandle.addEventListener('pointercancel', onPointerUp);
    });
  }

  if (removeBtn) {
    removeBtn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const character = currentCharacter();
      if (character && canEditCurrent()) {
        delete character.data.image;
        await save();
        render();
      }
    });
  }

  app.querySelectorAll('[data-add-mount]').forEach((btn) => {
    btn.addEventListener('click', async (e) => {
      e.preventDefault();
      const character = currentCharacter();
      if (!character || !canEditCurrent()) return;
      if (!Array.isArray(character.data.tables.Monture)) {
        character.data.tables.Monture = [];
      }
      const newIndex = character.data.tables.Monture.length;
      character.data.tables.Monture.push({});
      await save();
      const targetPath = `tables.Monture.${newIndex}.0`;
      render(targetPath, true);
    });
  });

  app.querySelectorAll('[data-delete-mount]').forEach((btn) => {
    btn.addEventListener('click', async (e) => {
      e.preventDefault();
      const character = currentCharacter();
      if (!character || !canEditCurrent()) return;
      const mountIndex = Number(btn.dataset.deleteMount);
      if (!Array.isArray(character.data.tables.Monture) || !Number.isInteger(mountIndex)) return;
      character.data.tables.Monture.splice(mountIndex, 1);
      if (character.data.tables.Monture.length === 0) {
        character.data.tables.Monture.push({});
      }
      await save();
      render();
    });
  });

  app.querySelectorAll('[data-mount-owlbear-btn]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const idx = Number(btn.dataset.mountOwlbearBtn);
      chooseOwlbearAssetForMount(idx);
    });
  });

  app.querySelectorAll('[data-mount-url-btn]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const idx = Number(btn.dataset.mountUrlBtn);
      promptMountImageUrl(idx);
    });
  });

  app.querySelectorAll('[data-mount-remove-btn]').forEach((btn) => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const character = currentCharacter();
      if (!character || !canEditCurrent()) return;
      const idx = Number(btn.dataset.mountRemoveBtn);
      removeMountImage(character, idx);
      await save();
      render();
    });
  });

  app.querySelectorAll('[data-mount-image-container]').forEach((container) => {
    container.addEventListener('click', (e) => {
      if (e.target.closest('button') || e.target.closest('.image-corner-handle')) return;
      const idx = Number(container.dataset.mountImageContainer);
      const character = currentCharacter();
      if (!character) return;
      const currentImg = getMountImage(character, idx);
      if (!currentImg) {
        if (OBR.isAvailable) {
          chooseOwlbearAssetForMount(idx);
        } else {
          promptMountImageUrl(idx);
        }
      }
    });
  });

  app.querySelectorAll('[data-mount-corner-handle]').forEach((cornerHandle) => {
    const mountIndex = Number(cornerHandle.dataset.mountCornerHandle);
    const mountCard = cornerHandle.closest('.mount-card');
    const imgContainer = mountCard?.querySelector(`[data-mount-image-container="${mountIndex}"]`);
    const mountLayout = mountCard?.querySelector('.mount-layout');

    if (!imgContainer || !mountLayout) return;

    cornerHandle.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      e.preventDefault();
      e.stopPropagation();

      try {
        cornerHandle.setPointerCapture(e.pointerId);
      } catch (err) {}

      const startScreenX = typeof e.screenX === 'number' && e.screenX !== 0 ? e.screenX : e.clientX;
      const startScreenY = typeof e.screenY === 'number' && e.screenY !== 0 ? e.screenY : e.clientY;
      const startWidth = imgContainer.offsetWidth;
      const startHeight = imgContainer.offsetHeight;
      let currentWidth = startWidth;
      let currentHeight = startHeight;

      cornerHandle.classList.add('resizing');
      const prevCursor = document.body.style.cursor;
      document.body.style.cursor = 'nwse-resize';
      document.body.style.userSelect = 'none';

      const onPointerMove = (moveEvent) => {
        const currScreenX = typeof moveEvent.screenX === 'number' && moveEvent.screenX !== 0 ? moveEvent.screenX : moveEvent.clientX;
        const currScreenY = typeof moveEvent.screenY === 'number' && moveEvent.screenY !== 0 ? moveEvent.screenY : moveEvent.clientY;
        const deltaX = currScreenX - startScreenX;
        const deltaY = currScreenY - startScreenY;

        currentWidth = Math.max(180, Math.min(850, Math.round(startWidth + deltaX)));
        currentHeight = Math.max(180, Math.min(1200, Math.round(startHeight + deltaY)));
        mountLayout.style.setProperty('--portrait-width', `${currentWidth}px`);
        mountLayout.style.setProperty('--portrait-height', `${currentHeight}px`);
      };

      const onPointerUp = (upEvent) => {
        try {
          if (cornerHandle.hasPointerCapture(upEvent.pointerId)) {
            cornerHandle.releasePointerCapture(upEvent.pointerId);
          }
        } catch (err) {}

        cornerHandle.removeEventListener('pointermove', onPointerMove);
        cornerHandle.removeEventListener('pointerup', onPointerUp);
        cornerHandle.removeEventListener('pointercancel', onPointerUp);

        cornerHandle.classList.remove('resizing');
        document.body.style.cursor = prevCursor;
        document.body.style.userSelect = '';

        const character = currentCharacter();
        if (character) {
          ensureMountRow(character, mountIndex);
          const row = character.data.tables.Monture[mountIndex];
          if (row) {
            row.imageSettings = {
              width: currentWidth,
              height: currentHeight
            };
            queueSave(300);
          }
        }
      };

      cornerHandle.addEventListener('pointermove', onPointerMove);
      cornerHandle.addEventListener('pointerup', onPointerUp);
      cornerHandle.addEventListener('pointercancel', onPointerUp);
    });
  });

  app.querySelectorAll('[data-add-power-theme]').forEach((btn) => {
    btn.addEventListener('click', async (e) => {
      e.preventDefault();
      const character = currentCharacter();
      if (!character || !canEditCurrent()) return;
      const themes = getPowerThemes(character);
      const newIdx = themes.length;
      themes.push({
        title: `Power Theme ${newIdx + 1}`,
        description: '',
        image: '',
        imageSettings: { width: 320, height: 420 },
        powers: [
          { name: '', description: '', roll: 'No Roll', damage: '', cost: '', charges: '' },
          { name: '', description: '', roll: 'No Roll', damage: '', cost: '', charges: '' }
        ]
      });
      await save();
      const targetPath = `powerThemes.${newIdx}.title`;
      render(targetPath, true);
    });
  });

  app.querySelectorAll('[data-delete-power-theme]').forEach((btn) => {
    btn.addEventListener('click', async (e) => {
      e.preventDefault();
      const character = currentCharacter();
      if (!character || !canEditCurrent()) return;
      const themeIdx = Number(btn.dataset.deletePowerTheme);
      const themes = getPowerThemes(character);
      if (!Number.isInteger(themeIdx) || !themes[themeIdx]) return;
      const themeTitle = themes[themeIdx].title || `Power Theme ${themeIdx + 1}`;
      if (window.confirm(`Are you sure you want to delete "${themeTitle}"?`)) {
        themes.splice(themeIdx, 1);
        if (themes.length === 0) {
          themes.push({
            title: 'Power Theme 1',
            description: '',
            image: '',
            imageSettings: { width: 320, height: 420 },
            powers: [{ name: '', description: '', roll: 'No Roll', damage: '', cost: '', charges: '' }]
          });
        }
        await save();
        render();
      }
    });
  });

  app.querySelectorAll('[data-add-power-row]').forEach((btn) => {
    btn.addEventListener('click', async (e) => {
      e.preventDefault();
      const character = currentCharacter();
      if (!character || !canEditCurrent()) return;
      const themeIdx = Number(btn.dataset.addPowerRow);
      const themes = getPowerThemes(character);
      if (!themes[themeIdx]) return;
      themes[themeIdx].powers ??= [];
      const newPIdx = themes[themeIdx].powers.length;
      themes[themeIdx].powers.push({
        name: '',
        description: '',
        roll: 'No Roll',
        damage: '',
        cost: '',
        charges: ''
      });
      await save();
      const targetPath = `powerThemes.${themeIdx}.powers.${newPIdx}.name`;
      render(targetPath, true);
    });
  });

  app.querySelectorAll('[data-delete-power-row]').forEach((btn) => {
    btn.addEventListener('click', async (e) => {
      e.preventDefault();
      const character = currentCharacter();
      if (!character || !canEditCurrent()) return;
      const [tStr, pStr] = (btn.dataset.deletePowerRow || '').split('.');
      const themeIdx = Number(tStr);
      const pIdx = Number(pStr);
      const themes = getPowerThemes(character);
      if (!themes[themeIdx]?.powers || !Number.isInteger(pIdx)) return;
      themes[themeIdx].powers.splice(pIdx, 1);
      if (themes[themeIdx].powers.length === 0) {
        themes[themeIdx].powers.push({ name: '', description: '', roll: 'No Roll', damage: '', cost: '', charges: '' });
      }
      await save();
      render();
    });
  });

  app.querySelectorAll('[data-roll-power-theme]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const themeIdx = Number(btn.dataset.rollPowerTheme);
      const pIdx = Number(btn.dataset.rollPowerIdx);
      const character = currentCharacter();
      if (!character) return;
      const themes = getPowerThemes(character);
      const theme = themes[themeIdx];
      const power = theme?.powers?.[pIdx];
      if (!power) return;

      const rollRank = power.roll || 'No Roll';
      const rankVal = getUniversalRankVal(rollRank);
      if (rankVal === null) return;

      const powerName = power.name?.trim() || `Power ${pIdx + 1}`;
      const themeTitle = theme.title?.trim() || `Power Theme ${themeIdx + 1}`;
      const fullName = `${themeTitle} — ${powerName}`;

      if (expireTempCounterStrikeFreeAction(character)) {
        render();
      }
      rollUniversalCheck(fullName, rankVal, 'standard', 0);
    });
  });

  app.querySelectorAll('[data-roll-power-damage-theme]').forEach((btn) => {
    btn.addEventListener('click', async (e) => {
      e.preventDefault();
      e.stopPropagation();
      const themeIdx = Number(btn.dataset.rollPowerDamageTheme);
      const pIdx = Number(btn.dataset.rollPowerDamageIdx);
      const character = currentCharacter();
      const themes = getPowerThemes(character);
      const theme = themes[themeIdx];
      const power = theme?.powers?.[pIdx];
      const error = btn.parentElement?.querySelector('.power-damage-roll-error');
      if (!power) return;

      const damage = String(power.damage ?? '').trim();
      if (!damage) {
        if (error) error.textContent = 'Enter a damage formula first.';
        return;
      }

      const resolvedDamage = translateFormula(damage, getCustomRollVariableMap(character));
      const parsed = parseDiceAndModifiers(resolvedDamage);
      if (!parsed || (!parsed.hasDice && !parsed.isNumeric)) {
        if (error) error.textContent = 'Damage formula did not resolve to a number or dice roll.';
        return;
      }

      if (error) error.textContent = '';
      const powerName = power.name?.trim() || `Power ${pIdx + 1}`;
      const themeTitle = theme.title?.trim() || `Power Theme ${themeIdx + 1}`;
      await rollFormulaEffect(`${themeTitle} — ${powerName}`, 'Damage', resolvedDamage);
    });
  });

  app.querySelectorAll('[data-theme-owlbear-btn]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const idx = Number(btn.dataset.themeOwlbearBtn);
      chooseOwlbearAssetForTheme(idx);
    });
  });

  app.querySelectorAll('[data-theme-url-btn]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const idx = Number(btn.dataset.themeUrlBtn);
      promptThemeImageUrl(idx);
    });
  });

  app.querySelectorAll('[data-theme-remove-btn]').forEach((btn) => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const character = currentCharacter();
      if (!character || !canEditCurrent()) return;
      const idx = Number(btn.dataset.themeRemoveBtn);
      removeThemeImage(character, idx);
      await save();
      render();
    });
  });

  app.querySelectorAll('[data-theme-image-container]').forEach((container) => {
    container.addEventListener('click', (e) => {
      if (e.target.closest('button') || e.target.closest('.image-corner-handle')) return;
      const idx = Number(container.dataset.themeImageContainer);
      const character = currentCharacter();
      if (!character) return;
      const currentImg = getThemeImage(character, idx);
      if (!currentImg) {
        if (OBR.isAvailable) {
          chooseOwlbearAssetForTheme(idx);
        } else {
          promptThemeImageUrl(idx);
        }
      }
    });
  });

  app.querySelectorAll('[data-theme-corner-handle]').forEach((cornerHandle) => {
    const themeIndex = Number(cornerHandle.dataset.themeCornerHandle);
    const themeCard = cornerHandle.closest('.power-theme-card');
    const imgContainer = themeCard?.querySelector(`[data-theme-image-container="${themeIndex}"]`);
    const themeLayout = themeCard?.querySelector('.power-theme-layout');

    if (!imgContainer || !themeLayout) return;

    cornerHandle.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      e.preventDefault();
      e.stopPropagation();

      try {
        cornerHandle.setPointerCapture(e.pointerId);
      } catch (err) {}

      const startScreenX = typeof e.screenX === 'number' && e.screenX !== 0 ? e.screenX : e.clientX;
      const startScreenY = typeof e.screenY === 'number' && e.screenY !== 0 ? e.screenY : e.clientY;
      const startWidth = imgContainer.offsetWidth;
      const startHeight = imgContainer.offsetHeight;
      let currentWidth = startWidth;
      let currentHeight = startHeight;

      cornerHandle.classList.add('resizing');
      const prevCursor = document.body.style.cursor;
      document.body.style.cursor = 'nwse-resize';
      document.body.style.userSelect = 'none';

      const onPointerMove = (moveEvent) => {
        const currScreenX = typeof moveEvent.screenX === 'number' && moveEvent.screenX !== 0 ? moveEvent.screenX : moveEvent.clientX;
        const currScreenY = typeof moveEvent.screenY === 'number' && moveEvent.screenY !== 0 ? moveEvent.screenY : moveEvent.clientY;
        const deltaX = currScreenX - startScreenX;
        const deltaY = currScreenY - startScreenY;

        currentWidth = Math.max(180, Math.min(850, Math.round(startWidth + deltaX)));
        currentHeight = Math.max(180, Math.min(1200, Math.round(startHeight + deltaY)));
        themeLayout.style.setProperty('--portrait-width', `${currentWidth}px`);
        themeLayout.style.setProperty('--portrait-height', `${currentHeight}px`);
      };

      const onPointerUp = (upEvent) => {
        try {
          if (cornerHandle.hasPointerCapture(upEvent.pointerId)) {
            cornerHandle.releasePointerCapture(upEvent.pointerId);
          }
        } catch (err) {}

        cornerHandle.removeEventListener('pointermove', onPointerMove);
        cornerHandle.removeEventListener('pointerup', onPointerUp);
        cornerHandle.removeEventListener('pointercancel', onPointerUp);

        cornerHandle.classList.remove('resizing');
        document.body.style.cursor = prevCursor;
        document.body.style.userSelect = '';

        const character = currentCharacter();
        if (character) {
          const themes = getPowerThemes(character);
          const theme = themes[themeIndex];
          if (theme) {
            theme.imageSettings = {
              width: currentWidth,
              height: currentHeight
            };
            queueSave(300);
          }
        }
      };

      cornerHandle.addEventListener('pointermove', onPointerMove);
      cornerHandle.addEventListener('pointerup', onPointerUp);
      cornerHandle.addEventListener('pointercancel', onPointerUp);
    });
  });

  // Sortable table headers
  app.querySelectorAll('.sortable-header[data-sort-table]').forEach((th) => {
    th.addEventListener('click', async (event) => {
      if (event.target.closest('.col-resize-handle')) return;
      const tableName = th.dataset.sortTable;
      const colIndex = parseInt(th.dataset.colIndex, 10);
      if (tableName && !isNaN(colIndex)) {
        await sortTable(tableName, colIndex);
      }
    });
  });

  app.querySelectorAll('.sortable-header[data-sort-power-theme]').forEach((th) => {
    th.addEventListener('click', async (event) => {
      if (event.target.closest('.col-resize-handle')) return;
      const themeIdx = parseInt(th.dataset.sortPowerTheme, 10);
      const colKey = th.dataset.powerCol;
      if (!isNaN(themeIdx) && colKey) {
        await sortPowerThemeTable(themeIdx, colKey);
      }
    });
  });

  app.querySelectorAll('.sortable-header[data-sort-ini-col]').forEach((th) => {
    th.addEventListener('click', (event) => {
      if (event.target.closest('.col-resize-handle')) return;
      const colKey = th.dataset.sortIniCol;
      if (colKey) {
        if (iniSortState.colKey === colKey) {
          iniSortState.direction = iniSortState.direction === 'asc' ? 'desc' : 'asc';
        } else {
          iniSortState.colKey = colKey;
          iniSortState.direction = 'asc';
        }
        render();
      }
    });
  });

  app.querySelectorAll('.sortable-header[data-sort-roll-col]').forEach((th) => {
    th.addEventListener('click', (event) => {
      if (event.target.closest('.col-resize-handle')) return;
      const colKey = th.dataset.sortRollCol;
      if (colKey) {
        if (rollHistorySortState.colKey === colKey) {
          rollHistorySortState.direction = rollHistorySortState.direction === 'asc' ? 'desc' : 'asc';
        } else {
          rollHistorySortState.colKey = colKey;
          rollHistorySortState.direction = 'asc';
        }
        render();
      }
    });
  });

  bindColumnResizing();
  bindPageResizing();
}

function bindColumnResizing() {
  app.querySelectorAll('.col-resize-handle').forEach((handle) => {
    const tableName = handle.dataset.tableName || activeTab;
    const colName = handle.dataset.colResize;
    const th = handle.closest('th');
    if (!th) return;

    const onPointerDown = (e) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      e.preventDefault();
      e.stopPropagation();

      try {
        handle.setPointerCapture(e.pointerId);
      } catch (err) {}

      const startScreenX = typeof e.screenX === 'number' && e.screenX !== 0 ? e.screenX : e.clientX;
      const startWidth = th.getBoundingClientRect().width;
      let currentWidth = startWidth;

      document.body.classList.add('col-resizing');
      handle.classList.add('resizing');

      const onPointerMove = (moveEvent) => {
        const currScreenX = typeof moveEvent.screenX === 'number' && moveEvent.screenX !== 0 ? moveEvent.screenX : moveEvent.clientX;
        const deltaX = currScreenX - startScreenX;
        currentWidth = Math.max(35, Math.min(1600, Math.round(startWidth + deltaX)));

        th.style.width = `${currentWidth}px`;
        th.style.minWidth = `${currentWidth}px`;
      };

      const onPointerUp = (upEvent) => {
        try {
          if (handle.hasPointerCapture(upEvent.pointerId)) {
            handle.releasePointerCapture(upEvent.pointerId);
          }
        } catch (err) {}

        handle.removeEventListener('pointermove', onPointerMove);
        handle.removeEventListener('pointerup', onPointerUp);
        handle.removeEventListener('pointercancel', onPointerUp);

        document.body.classList.remove('col-resizing');
        handle.classList.remove('resizing');

        savePlayerColumnWidth(tableName, colName, currentWidth);
      };

      handle.addEventListener('pointermove', onPointerMove);
      handle.addEventListener('pointerup', onPointerUp);
      handle.addEventListener('pointercancel', onPointerUp);
    };

    handle.addEventListener('pointerdown', onPointerDown);

    handle.addEventListener('dblclick', (e) => {
      e.preventDefault();
      e.stopPropagation();
      savePlayerColumnWidth(tableName, colName, null);
      th.style.width = '';
      th.style.minWidth = '';
      render();
    });
  });
}

function bindPageResizing() {
  const frame = app.querySelector('.sheet-frame');
  if (!frame) return;

  app.querySelectorAll('.page-resize-handle').forEach((handle) => {
    const dir = handle.dataset.direction;

    const onPointerDown = (e) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      e.preventDefault();
      e.stopPropagation();

      try {
        handle.setPointerCapture(e.pointerId);
      } catch (err) {}

      const startScreenX = typeof e.screenX === 'number' && e.screenX !== 0 ? e.screenX : e.clientX;
      const startScreenY = typeof e.screenY === 'number' && e.screenY !== 0 ? e.screenY : e.clientY;

      const currentStyle = getComputedStyle(document.documentElement);
      const initialWidth = parseInt(currentStyle.getPropertyValue('--sheet-width')) || frame.offsetWidth || window.innerWidth;
      const initialHeight = parseInt(currentStyle.getPropertyValue('--sheet-height')) || frame.offsetHeight || window.innerHeight;

      let currentWidth = initialWidth;
      let currentHeight = initialHeight;

      document.body.classList.add('page-resizing');
      handle.classList.add('active');
      const prevCursor = document.body.style.cursor;
      document.body.style.cursor = getComputedStyle(handle).cursor;

      const onPointerMove = (moveEvent) => {
        const currScreenX = typeof moveEvent.screenX === 'number' && moveEvent.screenX !== 0 ? moveEvent.screenX : moveEvent.clientX;
        const currScreenY = typeof moveEvent.screenY === 'number' && moveEvent.screenY !== 0 ? moveEvent.screenY : moveEvent.clientY;

        const deltaX = currScreenX - startScreenX;
        const deltaY = currScreenY - startScreenY;

        if (dir.includes('r')) {
          currentWidth = Math.max(480, Math.min(2560, Math.round(initialWidth + deltaX)));
        } else if (dir.includes('l')) {
          currentWidth = Math.max(480, Math.min(2560, Math.round(initialWidth - deltaX)));
        }

        if (dir.includes('b')) {
          currentHeight = Math.max(400, Math.min(2000, Math.round(initialHeight + deltaY)));
        }

        applyPageSize(currentWidth, currentHeight, false);
      };

      const onPointerUp = (upEvent) => {
        try {
          if (handle.hasPointerCapture(upEvent.pointerId)) {
            handle.releasePointerCapture(upEvent.pointerId);
          }
        } catch (err) {}

        handle.removeEventListener('pointermove', onPointerMove);
        handle.removeEventListener('pointerup', onPointerUp);
        handle.removeEventListener('pointercancel', onPointerUp);

        document.body.classList.remove('page-resizing');
        handle.classList.remove('active');
        document.body.style.cursor = prevCursor;

        applyPageSize(currentWidth, currentHeight, true);
      };

      handle.addEventListener('pointermove', onPointerMove);
      handle.addEventListener('pointerup', onPointerUp);
      handle.addEventListener('pointercancel', onPointerUp);
    };

    handle.addEventListener('pointerdown', onPointerDown);

    handle.addEventListener('dblclick', async (e) => {
      e.preventDefault();
      e.stopPropagation();
      const defaults = await getDefaultWindowDimensions();
      applyPageSize(defaults.width, defaults.height, true, true);
    });
  });
}

if (typeof window !== 'undefined') {
  const flushSave = () => {
    if (saveTimeout) {
      clearTimeout(saveTimeout);
      saveTimeout = null;
    }
    try {
      state.updatedAt = Date.now();
      const payload = JSON.stringify({
        ...state,
        deletedCharacterIds: Array.from(pendingDeletedCharacterIds)
      });
      if (navigator.sendBeacon) {
        const blob = new Blob([payload], { type: 'application/json' });
        navigator.sendBeacon(`${CLOUD_API_BASE}/api/sync`, blob);
      } else {
        fetch(`${CLOUD_API_BASE}/api/sync`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: payload,
          keepalive: true
        }).catch(() => {});
      }
    } catch (e) {}
    save();
  };
  window.addEventListener('beforeunload', flushSave);
  window.addEventListener('pagehide', flushSave);
}

initialise().catch((error) => {
  console.error(error);
  app.innerHTML = '<div class="empty-note">Unable to connect to the character sheet service.</div>';
});
