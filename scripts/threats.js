// Finds Threats and judges how dangerous each one is to the party.
import * as maths from "./maths.js";
import { readTarget, readFighter, readWeapon, readPower, readAbility, canWound } from "./read.js";

const TIERS = ["first", "second", "third", "fourth", "fifth"];
export const ROLES = { T: "Troop", E: "Elite", A: "Adversary", M: "Monstrous Creature" };

const BATCH = 50;          // how many Threats to fetch at once
const library = new Map(); // each compendium's Threats, kept until the next full scan
const picked = new Map();  // Threats opened one at a time, for the Encounter tab

// Lots of modules call their compendium "Threats", so put the module's name in front
function nameOf(pack) {
  const { packageName, packageType } = pack.metadata;
  const owner = { module: game.modules.get(packageName)?.title, system: game.system.title, world: "World compendium" }[packageType];
  return owner && owner !== pack.title ? `${owner} (${pack.title})` : pack.title;
}

// Every compendium that holds Threats
export function threatPacks() {
  return game.packs.filter(pack => pack.documentName === "Actor").map(pack => ({
    pack, id: pack.collection, name: nameOf(pack),
    ids: pack.index.filter(entry => entry.type === "threat").map(entry => entry._id)
  })).filter(({ ids }) => ids.length);
}

export const isLoaded = id => library.has(id);
export const threatsIn = id => library.get(id) ?? [];
export function forgetThreats() {
  library.clear();
  picked.clear();
}

// One Threat by its link. Gives null if its compendium is turned off.
export async function findThreat(uuid) {
  if (picked.has(uuid)) return picked.get(uuid);
  let actor = null;
  try {
    actor = await fromUuid(uuid);
  } catch { /* its module is missing */ }
  if (!actor) return null;
  const threat = { actor };
  if (actor.pack) picked.set(uuid, threat); // Threats in the world can change, so read those fresh each time
  return threat;
}

// Read some compendiums in small batches, so the window stays responsive and can show progress
export async function loadPacks(packs, onProgress) {
  const total = packs.reduce((sum, { ids }) => sum + ids.length, 0);
  let done = 0;
  await Promise.all(packs.map(async ({ pack, id, name, ids }) => {
    const threats = [];
    try {
      for (let i = 0; i < ids.length; i += BATCH) {
        const actors = await pack.getDocuments({ _id__in: ids.slice(i, i + BATCH) });
        threats.push(...actors.map(actor => ({ actor, source: name })));
        onProgress(done += actors.length, total);
        await new Promise(resolve => setTimeout(resolve)); // let the screen update
      }
    } catch (error) {
      ui.notifications.warn(`Encounter Builder: could not finish reading ${name}.`);
      console.warn(error);
    }
    library.set(id, threats);
  }));
}

export function worldThreats() {
  return game.actors.filter(a => a.type === "threat").map(actor => ({ actor, source: "This world" }));
}

export const keywordsOf = actor => actor.itemTypes.keyword.map(k => k.name.toUpperCase());

// Keywords that say what something is, not whose side it's on
const NOT_FACTIONS = ["PSYKER", "BEAST", "MONSTER", "MUTANT", "VEHICLE", "CHAMPION", "SWARM", "CAVALRY", "VETERAN"];
const factionsOf = actor => new Set(keywordsOf(actor).filter(k => !NOT_FACTIONS.includes(k)));

// Scores how well a Threat suits a leader, from the factions they share. Rare ones count for more,
// so a Kabal scores higher than just being Aeldari. 0 means they share nothing.
export function matchTo(leader, pool) {
  const wanted = factionsOf(leader);
  const counts = {};
  for (const { actor } of pool) for (const k of factionsOf(actor)) counts[k] = (counts[k] ?? 0) + 1;
  return actor => actor.uuid === leader.uuid ? 0
    : [...factionsOf(actor)].filter(k => wanted.has(k)).reduce((sum, k) => sum + Math.log(1 + pool.length / counts[k]), 0);
}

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

// Every attack one fighter could make against another, as { name, kind, attack, dice, talents }
function listAttacks(attacker, defender, { mob = 0, weapons = attacker.actor.itemTypes.weapon } = {}) {
  const { psychicPower, ability } = attacker.actor.itemTypes;
  const powers = psychicPower.filter(p => canWound(p.system));
  const abilities = ability.filter(a => canWound(a.system));
  return [
    ...weapons.flatMap(w => (w.system.isMelee ? ["melee"] : ["ranged", "short range"]).map(kind =>
      ({ name: w.name, kind, ...readWeapon(attacker, w, defender, { range: kind === "short range" ? "short" : "medium", mob }) }))),
    ...powers.map(p => ({ name: p.name, kind: "psychic", ...readPower(attacker, p, defender) })),
    ...abilities.map(a => ({ name: a.name, kind: a.system.test?.self ? "ability" : abilityType(a), ...readAbility(attacker, a, defender) }))
  ];
}

function judgeAttack(entry, target, role) {
  const { attack } = entry;
  const odds = maths.attackOdds(attack, target);
  const meets = maths.meetsBar(role, odds);
  return {
    ...entry, odds, meets,
    chance: maths.chanceToWound(odds, maths.ruleFor(role).wounds),
    lethality: attack.certain ? 0 : maths.lethality(odds, target.maxWounds),
    label: role === "T" ? maths.mobLabel(odds) : meets ? "On target" : "Weak"
  };
}

// The kinds of attack that count towards a rating. Short range and special effects only show in Details.
const RATED = ["melee", "ranged", "psychic", "ability"];
const strongest = attacks => attacks.toSorted((a, b) => b.lethality - a.lethality || b.chance - a.chance || b.odds.average - a.odds.average)[0];

// What an Agent can do to a Threat with their equipped weapons, powers and abilities.
// surest is the attack most likely to wound it. hardest causes the most Wounds on average.
function fightBack(agent, threat) {
  const equipped = agent.actor.itemTypes.weapon.filter(w => w.system.equipped);
  const attacks = listAttacks(agent, threat, equipped.length ? { weapons: equipped } : {})
    .filter(a => RATED.includes(a.kind))
    .map(a => ({ ...a, odds: maths.attackOdds(a.attack, threat.target) }));
  const surest = attacks.toSorted((a, b) => maths.chanceToWound(b.odds, 1) - maths.chanceToWound(a.odds, 1))[0];
  const hardest = attacks.toSorted((a, b) => b.odds.average - a.odds.average)[0];
  return { surest, hardest, able: !surest || maths.fightsBack(surest.odds) }; // an Agent with no attacks helps in other ways
}

// Average time for the party to drop a Threat, in rounds. Adversaries roll Determination without spending Ruin.
// One that never suffers Shock could keep rolling it forever, so that's left out and the time is only a minimum.
function partyTime(party, { actor, target }, role) {
  const { determination, shock } = actor.system.combat;
  const rolls = role === "A" || role === "M" ? determination?.total ?? 0 : 0;
  const dice = shock?.max ? rolls : 0;
  const attacks = party.map(({ hardest }) => hardest).filter(Boolean);
  const wounds = attacks.reduce((sum, { odds }) => sum + odds.average, 0);
  const soaked = attacks.filter(a => a.attack.mortal.length < 2) // Mortal Wounds can't be soaked
    .reduce((sum, { odds }) => sum + maths.averageSoak(odds, dice), 0);
  return { time: maths.timeToDrop(target.maxWounds, wounds, soaked, shock?.max), atLeast: rolls > dice };
}

// call is the GM's own verdict: "more", "less" or nothing
export function judge(entry, party, { tier, mob, call }) {
  const { actor } = entry;
  const role = roleAt(actor, tier);
  if (role !== "T") mob = 1; // only Troops fight as a Mob
  const threat = entry.fighter ??= readFighter(actor);

  const agents = party.map(agent => {
    const attacks = listAttacks(threat, agent, { mob }).map(attack => judgeAttack(attack, agent.target, role));
    const best = RATED.map(kind => strongest(attacks.filter(a => a.kind === kind))).filter(Boolean);
    return { agent, attacks, best, meets: attacks.some(a => RATED.includes(a.kind) && a.meets), back: fightBack(agent, threat) };
  });

  const { time, atLeast } = partyTime(agents.map(a => a.back), threat, role);
  const countLethal = level => agents.filter(({ best }) => Math.max(0, ...best.map(a => a.lethality)) === level).length;

  return {
    ...entry, role, agents, mob, call,
    speed: actor.system.combat.speed,
    time, atLeast, rounds: role === "T" ? null : Math.ceil(time),
    tooLong: role !== "T" && Math.ceil(time) > maths.ruleFor(role).rounds,
    able: agents.filter(a => a.back.able).length, // how many Agents can fight back
    meets: { more: party.length, less: 0 }[call] ?? agents.filter(a => a.meets).length,
    extremes: countLethal(2), highs: countLethal(1),
    danger: agents.reduce((sum, { best }) => sum + Math.max(0, ...best.map(a => a.chance)), 0)
  };
}
