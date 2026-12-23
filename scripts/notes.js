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

const plainText = html => String(html ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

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
