// Turns results into the words and numbers shown in the window.
import * as maths from "./maths.js";
import { ROLES, keywordsOf } from "./threats.js";
import { sortNotes } from "./notes.js";

// "<1%" keeps a tiny chance apart from 0%, which is impossible
const percent = chance => chance > 0 && chance < 0.01 ? "<1%" : `${Math.round(chance * 100)}%`;
const LETHAL = { 2: { level: "extreme", label: "Extreme" }, 1: { level: "high", label: "High" } };
const CALLS = { less: "Less dangerous", "": "By the numbers", more: "More dangerous" };

// "39 (9 Weapon Skill + 30 from Mob of 60)", or just "9 (Weapon Skill)"
function describeSum(total, parts) {
  const used = Object.entries(parts).filter(([, n]) => n);
  if (!used.length) return total;
  const text = used.length === 1 ? used[0][0] : used.map(([label, n]) => `${n} ${label}`).join(" + ").replaceAll("+ -", "- ");
  return `${total} (${text})`;
}

// "7 +1 ED", "1-3 Mortal", or both
function describeDamage({ damage, ed, mortal }) {
  const parts = [];
  if (damage || ed) parts.push(ed ? `${damage} +${ed} ED` : damage);
  const [low, high] = [mortal.findIndex(p => p), mortal.length - 1];
  if (high) parts.push(`${low === high ? high : `${low}-${high}`} Mortal`);
  return parts.join(", ") || "0";
}

// "+2 dice, +1 ED"
const describeChanges = changes => Object.entries(changes).map(([label, n]) => `${n > 0 ? "+" : ""}${n} ${label}`).join(", ");

// The parts of the damage that came from talents. Dice and DN already show theirs.
function describeBonus({ used }) {
  return used.map(({ name, changes: { dice, DN, ...damage } }) => ({ name, text: describeChanges(damage) }))
    .filter(({ text }) => text).map(({ name, text }) => `${text} from ${name}`).join(", ");
}

function describeAttack({ name, kind, attack, dice, dn, talents, odds, lethality }, target) {
  const { certain, pool, ap } = attack;
  return {
    name, kind, level: LETHAL[lethality]?.level,
    dice: certain ? "No roll" : describeSum(pool, dice),
    dn: certain ? "-" : describeSum(attack.dn, dn),
    damage: describeDamage(attack), bonus: describeBonus(talents),
    ap: target.invulnerable && ap ? `-${ap} (ignored)` : ap ? `-${ap}` : "0",
    hit: percent(odds.hit), one: percent(maths.chanceToWound(odds, 1)), two: percent(maths.chanceToWound(odds, 2)),
    drop: certain ? "-" : percent(maths.chanceToDrop(odds, target))
  };
}

function describeRating({ kind, chance, meets, label, lethality }) {
  return { name: kind, chance: percent(chance), fill: Math.round(chance * 100), level: meets ? "fair" : "weak", label, ...LETHAL[lethality] };
}

// "Fights back 95%", or "Struggles 18%"
function describeBack({ surest, able }) {
  if (!surest) return { label: "No attacks" };
  return {
    label: able ? "Fights back" : "Struggles", struggles: !able,
    chance: percent(maths.chanceToWound(surest.odds, 1)), weapon: `${surest.name} (${surest.kind})`
  };
}

// Talents that depend on the situation: "Kara's Cameleoline Cloak (+1 DN)"
function describeOptional(attacks) {
  const counted = new Set(attacks.flatMap(a => a.talents.used.map(t => t.name)));
  const found = new Map();
  for (const { name, owner, changes } of attacks.flatMap(a => a.talents.optional)) {
    if (counted.has(name)) continue; // such as a bonus that only counts at short range
    const label = owner ? `${owner}'s ${name}` : name;
    found.set(label, (found.get(label) ?? new Set()).add(describeChanges(changes)));
  }
  return [...found].map(([label, changes]) => `${label} (${[...changes].join(" or ")})`).join(", ");
}

export const describeRounds = (rounds, atLeast) => rounds === null ? "-" : rounds > 20 ? "20+" : atLeast ? `${rounds}+` : rounds;

// What Details shows about one Agent
export function describeDetails({ agent, attacks, back }) {
  return {
    name: agent.name, target: agent.target, optional: describeOptional(attacks), back: describeBack(back),
    attacks: attacks.map(attack => describeAttack(attack, agent.target))
  };
}

export function describeRow(result) {
  const { actor, role, rounds, atLeast, tooLong, agents, call } = result;
  const attacks = agents.flatMap(a => a.attacks);
  const covered = attacks.flatMap(a => [a, ...a.talents.used, ...a.talents.optional]).filter(t => !t.owner).map(t => t.name);
  const notes = sortNotes(actor, new Set(covered));

  return {
    uuid: actor.uuid, name: actor.name, img: actor.img, source: result.source,
    role: ROLES[role] ?? "Unrated", isTroop: role === "T", mob: result.mob, speed: result.speed,
    rounds: describeRounds(rounds, atLeast), over: tooLong ? maths.ruleFor(role).rounds : null,
    cells: agents.map(a => ({ ratings: a.best.map(describeRating), back: describeBack(a.back) })),
    notes, also: notes.map(n => n.tag).filter(tag => tag !== "Other").join(", "),
    called: call ? CALLS[call] : "",
    calls: Object.entries(CALLS).map(([value, label]) => ({ value, label, selected: value === (call ?? "") })),
    keywords: keywordsOf(actor).join(", ") || "None"
  };
}
