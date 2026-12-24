// Sorts the abilities that numbers can't cover, by looking for key words in their text.
const TAGS = {
  "Fear": /\b(fear|terror)\b[^.]{0,20}\btest/i,
  "Mortal Wounds": /\b(suffer|inflict|take|deal|cause)\w*\b[^.]{0,60}mortal wound/i,
  "Extra damage": /\b\d+\s*\+\s*\d+\s*ED\b/i,
  "Extra attacks": /\b(additional|extra|immediate|second|two|three)\s+(\w+\s+){0,2}attacks?\b/i,
  "Conditions": /(?<!\b(cannot|not|never) )\b(suffer|inflict|gain|become|is|are)\w*\b[^.]{0,30}\b(blinded|poisoned|staggered|prone|restrained|pinned|on fire|bleeding|hindered|vulnerable|exhausted)\b/i,
  "Healing": /\b(regain|heal|restore|recover)\w*\b[^.]{0,40}\b(wound|shock)/i,
  "Reinforcements": /\b(summons?|summoned|reinforcements?)\b/i
};

// Text without its formatting, with links such as "@UUID[...]{Poisoned}" as plain words
const plainText = html => String(html ?? "").replace(/<[^>]+>/g, " ").replace(/@\w+\[[^\]]*\]\{([^}]*)\}/g, "$1").replace(/\s+/g, " ").trim();

// Gives [{ tag: "Fear", names: "Battlecry, Howl" }]. Skips the names already counted in the attacks.
export function sortNotes(actor, counted) {
  const { ability, talent, psychicPower } = actor.itemTypes;
  const notes = {};
  for (const { name, system } of [...ability, ...psychicPower, ...talent]) {
    if (counted.has(name) || system.abilityType === "determination") continue;
    const text = `${plainText(system.description)} ${plainText(system.effect)}`;
    const tags = Object.keys(TAGS).filter(tag => TAGS[tag].test(text));
    for (const tag of tags.length ? tags : ["Other"]) (notes[tag] ??= new Set()).add(name);
  }
  return [...Object.keys(TAGS), "Other"].filter(tag => notes[tag]).map(tag => ({ tag, names: [...notes[tag]].join(", ") }));
}

// Lines nearly every Threat has: "Spend 1 Ruin to roll 8d6." and "This Threat may use Ruin Actions and has 3 personal Ruin."
// Any that say more than that are kept.
const STANDARD = /^(?:(?:spend \d+ ruin to )?roll (?:\[\[\/\w+ )?\d+d6(?:\]\])?|[^.]*\bmay (?:use|take) ruin actions(?: and (?:has|begins with) \d+ personal ruin)?)\.?$/i;
const isStandard = ({ system }) => STANDARD.test(plainText(system.description));

// "Battlecry: WAAAGH!", as the books write it. Some Threats already have "Battlecry:" in the name.
function readRule({ name, system }) {
  const types = game.wng.config.abilityTypes;
  const [, start, rest] = /^(\w+):\s*(.+)$/.exec(name.trim()) ?? [];
  const inName = start?.toLowerCase() in types ? start.toLowerCase() : null;
  const type = types[system.abilityType] ? system.abilityType : inName;
  const title = inName ? rest : name.trim();
  // Some descriptions repeat the name at the start
  const repeated = new RegExp(`^(\\s*(?:<p[^>]*>)?\\s*)(?:<(?:strong|b)>)?${RegExp.escape(title)}(?:</(?:strong|b)>)?\\s*[:.]\\s*(?:</(?:strong|b)>)?\\s*`, "i");
  const label = type && game.i18n.localize(types[type]);
  return {
    type, title: [label, title.toLowerCase() === type ? "" : title].filter(Boolean).join(": "),
    text: (system.description ?? "").replace(repeated, "$1")
  };
}

// The same for rules that are duplicates: the title and every number match. Wording can differ between books,
// but a DN 4 and a DN 5 Fear Test are different rules. With no name of its own, the whole text has to match.
export function ruleKey({ type, title, text }) {
  const plain = plainText(text).replace(/\bp(?:ages?|\.)?\s*\d+/gi, "");
  const letters = title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  return letters === type ? `${letters}|${plain}` : `${letters}|${plain.match(/\d+/g) ?? ""}`;
}

// The Bonuses then the Abilities of one Threat, in the order the books print them.
// Leaves out the standard lines, and Bonuses the danger numbers already include.
export function specialRules(actor, counted) {
  const { ability, talent } = actor.itemTypes;
  const order = Object.keys(game.wng.config.abilityTypes);
  const bonuses = talent.filter(t => !counted.has(t.name) && !isStandard(t)).map(readRule);
  const abilities = ability.filter(a => !isStandard(a)).map(readRule).toSorted((a, b) => order.indexOf(a.type) - order.indexOf(b.type));
  return [...bonuses, ...abilities];
}
