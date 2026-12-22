// Turns results into the words and numbers shown in the window.
import * as maths from "./maths.js";
import { ROLES, keywordsOf } from "./threats.js";
import { sortNotes } from "./notes.js";

const percent = chance => `${Math.round(chance * 100)}%`;
const CALLS = { less: "Less dangerous", "": "By the numbers", more: "More dangerous" };

// "39 (9 Weapon Skill + 30 from Mob of 60)"
function describeDice({ pool, certain }, dice) {
  if (certain) return "No roll";
  const parts = Object.entries(dice).filter(([, n]) => n).map(([label, n]) => `${n} ${label}`);
  return `${pool} (${parts.join(" + ").replaceAll("+ -", "- ")})`;
}

// "7 +1 ED", "1d3 Mortal", or both
function describeDamage({ damage, ed, mortal }) {
  const parts = [];
  if (damage || ed) parts.push(ed ? `${damage} +${ed} ED` : damage);
  const [low, high] = [mortal.findIndex(p => p), mortal.length - 1];
  if (high) parts.push(`${low === high ? high : `${low}-${high}`} Mortal`);
  return parts.join(", ") || "0";
}

function describeAttack({ name, kind, attack, dice, dn, odds, extreme }, target) {
  return {
    name, kind, extreme, dn: dn ?? "-",
    dice: describeDice(attack, dice),
    damage: describeDamage(attack),
    ap: target.invulnerable && attack.ap ? `-${attack.ap} (ignored)` : attack.ap ? `-${attack.ap}` : "0",
    hit: percent(odds.hit), one: percent(maths.chanceToWound(odds, 1)), two: percent(maths.chanceToWound(odds, 2)),
    drop: attack.certain ? "-" : percent(maths.chanceToDrop(odds, target.maxWounds, 2))
  };
}

function describeRating(attack) {
  const level = attack.extreme ? "extreme" : attack.meets ? "fair" : "weak";
  return { name: attack.kind, level, chance: percent(attack.chance), label: attack.extreme ? "Extreme" : attack.label };
}

// "Dakka! (+2 dice or +3 dice)". The same talent can do more with a different weapon.
function listTalents(attacks, list) {
  const found = new Map();
  for (const { talents } of attacks) {
    for (const { name, change } of talents[list]) found.set(name, (found.get(name) ?? new Set()).add(change));
  }
  return found;
}
const describeTalents = found => [...found].map(([name, changes]) => `${name} (${[...changes].join(" or ")})`).join(", ");

export function describeRow(result) {
  const { actor, role, rounds, agents, call } = result;
  const attacks = agents.flatMap(a => a.attacks);
  const used = listTalents(attacks, "used");
  const optional = listTalents(attacks, "optional");
  for (const name of used.keys()) optional.delete(name); // such as a bonus that only counts at short range
  const notes = sortNotes(actor, new Set([...used.keys(), ...optional.keys(), ...attacks.map(a => a.name)]));

  return {
    uuid: actor.uuid, name: actor.name, img: actor.img, source: result.source,
    role: ROLES[role] ?? "Unrated", isTroop: role === "T", mob: result.mob, speed: result.speed,
    rounds: rounds === null ? "-" : rounds > 20 ? "20+" : rounds,
    cells: agents.map(a => a.best.map(describeRating)),
    agents: agents.map(a => ({
      name: a.agent.name, target: a.agent.target, attacks: a.attacks.map(attack => describeAttack(attack, a.agent.target))
    })),
    used: describeTalents(used), optional: describeTalents(optional), notes,
    also: notes.map(n => n.tag).filter(tag => tag !== "Other").join(", "),
    called: call ? CALLS[call] : "",
    calls: Object.entries(CALLS).map(([value, label]) => ({ value, label, selected: value === (call ?? "") })),
    keywords: keywordsOf(actor).join(", ") || "None"
  };
}
