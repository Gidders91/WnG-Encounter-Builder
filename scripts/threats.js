// Finds Threats and judges how dangerous each one is to the party.
import * as maths from "./maths.js";
import { readTarget, readFighter, readWeapon, readPower, readAbility, canWound } from "./read.js";

const TIERS = ["first", "second", "third", "fourth", "fifth"];
export const ROLES = { T: "Troop", E: "Elite", A: "Adversary", M: "Monstrous Creature" };

let library = null;

// Lots of modules call their compendium "Threats", so put the module's name in front
function nameOf(pack) {
  const { packageName, packageType } = pack.metadata;
  const owner = { module: game.modules.get(packageName)?.title, system: game.system.title, world: "World compendium" }[packageType];
  return owner && owner !== pack.title ? `${owner} (${pack.title})` : pack.title;
}

// Load every Threat from the compendiums once, then keep them until rescan
export async function loadThreats({ rescan = false } = {}) {
  if (library && !rescan) return library;
  ui.notifications.info("Encounter Builder: reading Threats from your compendiums.");
  library = [];
  for (const pack of game.packs.filter(p => p.documentName === "Actor")) {
    if (!pack.index.some(entry => entry.type === "threat")) continue;
    const threats = await pack.getDocuments({ type: "threat" });
    const source = nameOf(pack);
    library.push(...threats.map(actor => ({ actor, source, sourceId: pack.collection })));
  }
  return library;
}

export function worldThreats() {
  return game.actors.filter(a => a.type === "threat").map(actor => ({ actor, source: "This world", sourceId: "world" }));
}

export const keywordsOf = actor => actor.itemTypes.keyword.map(k => k.name.toUpperCase());

// Troop, Elite or Adversary at this Tier. Older books stop at Tier 4, so fall back to the last rating given.
export function roleAt(actor, tier) {
  for (let i = tier - 1; i >= 0; i--) {
    const role = (actor.system.bio.threat[TIERS[i]] ?? "").trim().charAt(0).toUpperCase();
    if (role) return role;
  }
  return "";
}

export function readAgent(actor) {
  return { id: actor.id, name: actor.name, actor, target: readTarget(actor), xp: actor.system.experience.spent };
}

// The system's name for when an ability happens, such as Annihilation
function abilityType({ system }) {
  return game.i18n.localize(game.wng.config.abilityTypes[system.abilityType] ?? "special");
}

// Every attack this Threat could make against one Agent, as { name, kind, attack, dice, talents }
function listAttacks(threat, agent, mob) {
  const { weapon, psychicPower, ability } = threat.actor.itemTypes;
  const powers = psychicPower.filter(p => canWound(p.system));
  const abilities = ability.filter(a => canWound(a.system));
  return [
    ...weapon.flatMap(w => (w.system.isMelee ? ["melee"] : ["ranged", "short range"]).map(kind =>
      ({ name: w.name, kind, ...readWeapon(threat, w, agent, { range: kind === "short range" ? "short" : "medium", mob }) }))),
    ...powers.map(p => ({ name: p.name, kind: "psychic", ...readPower(threat, p, agent) })),
    ...abilities.map(a => ({ name: a.name, kind: a.system.test?.self ? "ability" : abilityType(a), ...readAbility(threat, a, agent) }))
  ];
}

function judgeAttack(entry, target, role) {
  const { attack } = entry;
  const odds = maths.attackOdds(attack, target);
  const meets = maths.meetsBar(role, odds);
  return {
    ...entry, odds, meets,
    dn: attack.certain ? null : Math.max(1, (attack.dn ?? target.defence) + attack.bonusDn),
    chance: maths.chanceToWound(odds, maths.ruleFor(role).wounds),
    extreme: !attack.certain && maths.isExtreme(odds, target.maxWounds),
    label: role === "T" ? maths.mobLabel(odds) : meets ? "On target" : "Weak"
  };
}

// The kinds of attack that count towards a rating. Short range and special effects only show in Details.
const RATED = ["melee", "ranged", "psychic", "ability"];
const strongest = attacks => attacks.toSorted((a, b) => b.chance - a.chance || b.odds.average - a.odds.average)[0];

// Average Wounds an Agent's best equipped weapon causes each turn
function agentDamage(agent, threat) {
  const weapons = agent.actor.itemTypes.weapon.filter(w => w.system.equipped);
  return Math.max(0, ...weapons.map(w => maths.attackOdds(readWeapon(agent, w, threat).attack, threat.target).average));
}

// call is the GM's own verdict: "more", "less" or nothing
export function judge(entry, party, { tier, mob, call }) {
  const { actor, source } = entry;
  const role = roleAt(actor, tier);
  const threat = entry.fighter ??= readFighter(actor); // kept with the compendium's Threats until rescan

  const agents = party.map(agent => {
    const attacks = listAttacks(threat, agent, mob).map(attack => judgeAttack(attack, agent.target, role));
    const best = RATED.map(kind => strongest(attacks.filter(a => a.kind === kind))).filter(Boolean);
    return { agent, attacks, best };
  });

  const damage = party.reduce((sum, agent) => sum + agentDamage(agent, threat), 0);
  const meets = agents.filter(({ best }) => best.some(a => a.meets)).length;

  return {
    ...entry, actor, source, role, agents, mob, call,
    speed: actor.system.combat.speed,
    rounds: role === "T" ? null : maths.roundsToDrop(threat.target.maxWounds, damage),
    meets: { more: party.length, less: 0 }[call] ?? meets,
    extremes: agents.filter(({ best }) => best.some(a => a.extreme)).length,
    danger: agents.reduce((sum, { best }) => sum + Math.max(0, ...best.map(a => a.chance)), 0)
  };
}
