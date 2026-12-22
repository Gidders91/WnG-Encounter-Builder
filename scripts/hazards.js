// Rolls Battlezone Hazards from the GM's own copy of Threat Assessment: Xenos.
// None of the book's text is stored here, only where its tables live.
const TABLES = "Compendium.wng-xenos.tables.RollTable.";
export const BATTLEZONES = {
  rzxDgbObdFGJYUct: "Deathworld",
  xtIeNsdgK3B1k9C4: "Forgeworld",
  QLBU5onJl5Tlsrl9: "Frozen Tundra",
  peRf1LDkV96pK3x0: "Hive City",
  tBXgkZMaqLE55uxX: "Space Hulk",
  sN067CdhaomQowV3: "Volcanic Wastes"
};

async function findTable(zone) {
  try {
    return await fromUuid(TABLES + zone);
  } catch {
    return null; // the module is missing or turned off
  }
}

// Roll one Hazard, avoiding any already in the list. A Hazard is saved as { zone, result }.
export async function rollHazard(zone, taken) {
  const table = await findTable(zone);
  for (let tries = 0; table && tries < 50; tries++) {
    const { results: [result] } = await table.roll({ recursive: false });
    if (result && !taken.some(h => h.result === result.id)) return { zone, result: result.id };
  }
  return null;
}

async function describeResult(result, zone) {
  const link = result.documentUuid ? `@UUID[${result.documentUuid}]` : "";
  const { TextEditor } = foundry.applications.ux;
  const plain = `${result.description ?? ""}${link}`;
  return {
    id: result.id, zone: BATTLEZONES[zone],
    roll: [...new Set(result.range)].join("-"),
    name: result.name, plain,
    text: await TextEditor.implementation.enrichHTML(plain)
  };
}

export async function describeHazards(hazards) {
  const found = await Promise.all(hazards.map(async ({ zone, result }) => {
    const match = (await findTable(zone))?.results.get(result);
    return match ? describeResult(match, zone) : null;
  }));
  return found.map((hazard, index) => ({ ...hazard, index })).filter(h => h.id);
}

// The whole table, so a Hazard can be picked by hand. Gives null if the table can't be found.
export async function listTable(zone) {
  const table = await findTable(zone);
  if (!table) return null;
  const results = table.results.contents.toSorted((a, b) => a.range[0] - b.range[0]);
  return Promise.all(results.map(result => describeResult(result, zone)));
}
