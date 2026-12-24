// Battlezone Hazards, from Threat Assessment: Xenos and from the GM's own roll tables.
// None of the book's text is stored here, only where its tables live.
const TAX = "wng-xenos.tables";
const TAX_TABLES = {
  rzxDgbObdFGJYUct: "Deathworld",
  xtIeNsdgK3B1k9C4: "Forgeworld",
  QLBU5onJl5Tlsrl9: "Frozen Tundra",
  peRf1LDkV96pK3x0: "Hive City",
  tBXgkZMaqLE55uxX: "Space Hulk",
  sN067CdhaomQowV3: "Volcanic Wastes"
};
const FOLDER = "Battlezone Hazards"; // any roll table in this folder is a Battlezone
const BLANK_ROWS = 6;

// Is this roll table in the Hazards folder, or in a folder inside it?
function isOwnTable(table) {
  let { folder } = table;
  while (folder && folder.name !== FOLDER) folder = folder.folder;
  return !!folder;
}

// Every Battlezone the GM can use, as { link: name }
export function listBattlezones() {
  const tax = !game.packs.has(TAX) ? []
    : Object.entries(TAX_TABLES).map(([id, name]) => [`Compendium.${TAX}.RollTable.${id}`, name]);
  const own = game.tables.filter(isOwnTable).map(table => [table.uuid, table.name]);
  return Object.fromEntries([...tax, ...own.sort((a, b) => a[1].localeCompare(b[1]))]);
}

// Make a table with blank rows in the Hazards folder, and open it for the GM to fill in
export async function createTable() {
  const folder = game.folders.find(f => f.type === "RollTable" && f.name === FOLDER)
    ?? await Folder.create({ name: FOLDER, type: "RollTable" });
  const results = Array.from({ length: BLANK_ROWS }, (_, i) => ({ type: CONST.TABLE_RESULT_TYPES.TEXT, range: [i + 1, i + 1] }));
  const table = await RollTable.create({ name: "New Battlezone", folder: folder.id, formula: `1d${BLANK_ROWS}`, results });
  openTable(table);
  return table.uuid;
}

export function openTable(table) {
  table.sheet.mode = "edit";
  table.sheet.render({ force: true });
}

export async function findTable(zone) {
  try {
    return await fromUuid(zone);
  } catch {
    return null; // the module is missing or turned off
  }
}

// Rows with something in them, in order
const filledRows = table => table.results.contents
  .filter(row => row.name || row.description || row.documentUuid)
  .toSorted((a, b) => a.range[0] - b.range[0]);

// Roll one Hazard, avoiding any already in the list. Gives null if there are none left.
export async function rollHazard(zone, taken) {
  const table = await findTable(zone);
  const free = table ? filledRows(table).filter(row => !taken.some(h => h.result === row.id)) : [];
  if (!free.length) return null;
  for (let tries = 0; tries < 50; tries++) {
    const { results: [row] } = await table.roll({ recursive: false });
    if (!row) break;
    if (free.some(f => f.id === row.id)) return { zone, result: row.id };
  }
  return { zone, result: free[Math.floor(Math.random() * free.length)].id }; // only unlikely rows are left
}

const enrich = html => foundry.applications.ux.TextEditor.implementation.enrichHTML(html);

// Some tables, such as the book's, start the text with a bold name: "<p><strong>Riot!</strong>: The many..."
const BOLD_NAME = /^(\s*<p[^>]*>\s*)<(strong|b)>([^<]+?)(?::\s*<\/\2>|<\/\2>\s*:)\s*/i;

function splitName({ name, description }) {
  const [start, paragraph, , bold] = (!name && BOLD_NAME.exec(description)) || [];
  if (!bold) return { name, description: description ?? "" };
  return { name: bold.replaceAll("&nbsp;", " ").replaceAll("&amp;", "&").trim(), description: paragraph + description.slice(start.length) };
}

async function describeResult(row, table) {
  const { name, description } = splitName(row);
  const plain = `${description}${row.documentUuid ? `@UUID[${row.documentUuid}]` : ""}`;
  return {
    id: row.id, zone: TAX_TABLES[table.id] ?? table.name, roll: [...new Set(row.range)].join("-"),
    name, plain, text: await enrich(plain)
  };
}

// One Hazard as text for a journal or chat, with its name in bold at the start
export function nameHazard({ name, plain }) {
  if (!name) return plain;
  const bold = `<strong>${foundry.utils.escapeHTML(name)}</strong>: `;
  return /^\s*<p[^>]*>/.test(plain) ? plain.replace(/^\s*<p[^>]*>/, start => start + bold) : `<p>${bold}</p>${plain}`;
}

// A Hazard is saved as { zone, result } if it came from a table, or { name, text } if the GM wrote it
export async function describeHazards(hazards) {
  return Promise.all(hazards.map(async (hazard, index) => {
    if (!hazard.zone) {
      const plain = `<p>${foundry.utils.escapeHTML(hazard.text).replaceAll("\n", "<br>")}</p>`;
      return { index, own: true, name: hazard.name, written: hazard.text, plain, text: await enrich(plain) };
    }
    const table = await findTable(hazard.zone);
    const row = table?.results.get(hazard.result);
    return row ? { index, ...await describeResult(row, table) } : { index, missing: true };
  }));
}

// The same, without any that are blank or whose table has gone
export async function finishedHazards(hazards) {
  return (await describeHazards(hazards)).filter(h => !h.missing && (!h.own || h.name || h.written));
}

// The whole table, so a Hazard can be picked by hand
export async function listTable(zone) {
  const table = await findTable(zone);
  return table ? Promise.all(filledRows(table).map(row => describeResult(row, table))) : [];
}
