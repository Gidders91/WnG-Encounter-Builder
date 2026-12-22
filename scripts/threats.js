// Finds Threats and judges how dangerous each one is to the party.
import * as maths from "./maths.js";
import { readTarget, readAttack } from "./read.js";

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

function judgeAttack(threat, weapon, range, agent, role, mob) {
  const attack = readAttack(threat, weapon, agent.target, { range, mob });
  const odds = maths.attackOdds(attack, agent.target);
  const meets = maths.meetsBar(role, odds);
  return {
    weapon: weapon.name, range, attack, odds, meets,
    dn: Math.max(1, (attack.dn ?? agent.target.defence) + attack.bonusDn),
    chance: maths.chanceToWound(odds, maths.ruleFor(role).wounds),
    extreme: maths.isExtreme(odds, agent.target.maxWounds),
    label: role === "T" ? maths.mobLabel(odds) : meets ? "On target" : "Weak"
  };
}

const strongest = attacks => attacks.toSorted((a, b) => b.chance - a.chance || b.odds.average - a.odds.average)[0];

// Average Wounds an Agent's best equipped weapon causes each turn
function agentDamage(agent, target) {
  const weapons = agent.actor.itemTypes.weapon.filter(w => w.system.equipped);
  return Math.max(0, ...weapons.map(w => maths.attackOdds(readAttack(agent.actor, w, target), target).average));
}

export function judge({ actor, source }, party, { tier, mob }) {
  const role = roleAt(actor, tier);

  const agents = party.map(agent => {
    const attacks = actor.itemTypes.weapon.flatMap(weapon =>
      (weapon.system.isMelee ? ["melee"] : ["medium", "short"]).map(range =>
        judgeAttack(actor, weapon, range, agent, role, mob)));
    return {
      agent, attacks,
      melee: strongest(attacks.filter(a => a.range === "melee")),
      ranged: strongest(attacks.filter(a => a.range === "medium"))
    };
  });

  const target = readTarget(actor);
  const damage = party.reduce((sum, agent) => sum + agentDamage(agent, target), 0);
  const best = agents.map(a => Math.max(a.melee?.chance ?? 0, a.ranged?.chance ?? 0));

  return {
    actor, source, role, agents, mob,
    speed: actor.system.combat.speed,
    rounds: role === "T" ? null : maths.roundsToDrop(target.maxWounds, damage),
    meets: agents.filter(a => a.melee?.meets || a.ranged?.meets).length,
    extremes: agents.filter(a => a.melee?.extreme || a.ranged?.extreme).length,
    danger: best.reduce((sum, chance) => sum + chance, 0),
    abilities: [...actor.itemTypes.ability, ...actor.itemTypes.psychicPower].map(i => i.name)
  };
}
