// Turns Foundry actors, weapons and powers into the plain numbers maths.js needs.
import { NORMAL_DIE, BRUTAL_DIE, mobBonus, formulaChances } from "./maths.js";
import { rollScripts, applyTalents } from "./talents.js";
import { plainText } from "./html.js";

const SIZE_BONUS = { large: 1, huge: 2, gargantuan: 3 };
const SKILL_NAMES = { weaponSkill: "Weapon Skill", ballisticSkill: "Ballistic Skill", psychicMastery: "Psychic Mastery" };

// "1d3" becomes 2, "2" becomes 2, empty becomes 0
const average = formula => Math.round(formulaChances(formula).reduce((sum, p, n) => sum + p * n, 0));
const rating = trait => parseInt(trait?.rating) || 0;

// What talents and abilities can say about Determination. Ones that cost a token or work once don't count.
const SOAKS_MORTAL = /\b(?:(?:may|can) roll determination|determination may be rolled) against mortal wounds(?! (?:from|inflicted|caused))/i;
const IGNORES_SHOCK = /(?<!\b(?:tokens?|once)\b[^.;]*)\bwounds?\b[^.;]{0,50}\b(?:ignored|negated)\b[^.;]{0,60}\b(?:instead of|rather than)\b[^.;]{0,40}\bshock\b/i;
const says = (actor, words) => [...actor.itemTypes.ability, ...actor.itemTypes.talent].some(i => words.test(plainText(i.system.description)));

export function readTarget(actor) {
  const { defence, resilience, wounds, shock, determination, size } = actor.system.combat;
  return {
    defence: defence.total,
    resilience: resilience.total,
    armour: resilience.armour ?? 0,
    invulnerable: !!resilience.invulnerable,
    advancedArmour: game.settings.get("wrath-and-glory", "advancedArmour"),
    maxWounds: wounds.max,
    maxShock: actor.type === "threat" && says(actor, IGNORES_SHOCK) ? 0 : shock?.max ?? 0, // 0 is a Threat that never suffers Shock
    determination: determination?.total ?? 0,
    soaksMortal: !!resilience.powerField || says(actor, SOAKS_MORTAL),
    sizeBonus: SIZE_BONUS[size] ?? 0,
    parry: actor.itemTypes.weapon.some(w => w.system.equipped && w.system.traits.has("parry"))
  };
}

// Everything needed to attack with an actor, or to attack it
export function readFighter(actor) {
  const scripts = rollScripts(actor);
  const items = [...actor.itemTypes.weapon, ...actor.itemTypes.psychicPower, ...actor.itemTypes.ability];
  return {
    actor,
    target: readTarget(actor),
    attackScripts: scripts.filter(s => !s.whenTargeted),
    defenceScripts: scripts.filter(s => s.whenTargeted),
    itemScripts: new Map(items.map(item => [item, rollScripts(item)]))
  };
}

// The damage part shared by weapons, powers and abilities
function readDamage({ damage, traits }, rank) {
  const total = part => (part.base ?? 0) + (part.bonus ?? 0) + (part.rank ?? 0) * rank;
  return {
    damage: total(damage) + average(damage.otherDamage?.wounds),
    ed: total(damage.ed) + average(damage.ed.dice),
    ap: Math.abs(total(damage.ap)) + average(damage.ap.dice),
    mortal: formulaChances(damage.otherDamage?.mortal),
    rending: rating(traits.has("rending")),
    rad: rating(traits.has("rad")),
    die: traits.has("brutal") ? BRUTAL_DIE : NORMAL_DIE
  };
}

export const canWound = ({ damage }) => !!damage?.enabled && [
  damage.base, damage.bonus, damage.ed.base, damage.ed.bonus, average(damage.ed.dice),
  average(damage.otherDamage?.mortal), average(damage.otherDamage?.wounds)
].some(n => n > 0);

const addUp = parts => Object.values(parts).reduce((sum, n) => sum + n, 0);
const addPart = (parts, name, n = 0) => { parts[name] = (parts[name] ?? 0) + n; };

// Add up the dice and the DN, then let talents change the attack.
// dice and dn hold every part by name, so the window can show where a number comes from.
function finish(attacker, defender, item, { rad, ...attack }, { dice, dn, kind, skill, range = null }) {
  const { actor } = attacker;
  const target = defender.actor;
  const attribute = actor.system.skills[skill].attribute;
  const args = {
    actor, target, item, skill, attribute, [kind]: item, tier: target.system.advances?.tier,
    data: { actor, item, skill, attribute, [kind]: item, targets: [{ actor: target }] },
    context: { flags: {} }, options: {},
    // This copies what scripts see in the system's roll window. Distance is left unknown.
    fields: {
      pool: addUp(dice), difficulty: addUp(dn), range, distance: undefined, wrath: 1, icons: 0,
      damage: 0, ed: { value: 0, dice: "" }, ap: { value: 0, dice: "" },
      damageDice: { values: { ones: 0, twos: 0, threes: 0, fours: 1, fives: 1, sixes: 2 }, addValue: 0 },
      aim: false, charging: false, surprise: false, salvo: "", level: "bound", calledShot: { size: "" }
    }
  };
  const talents = applyTalents([...attacker.attackScripts, ...attacker.itemScripts.get(item) ?? [], ...defender.defenceScripts], args);
  for (const { name, changes } of talents.used) {
    addPart(dice, `from ${name}`, changes.dice);
    addPart(dn, name, changes.DN);
  }

  const { fields } = args;
  const { values, addValue } = fields.damageDice;
  const die = attack.die.map((icons, i) => icons + Object.values(values)[i] - NORMAL_DIE[i]);
  return {
    dice, dn, talents,
    attack: {
      ...attack,
      pool: Math.max(0, fields.pool),
      dn: Math.max(1, fields.difficulty),
      damage: attack.damage + fields.damage,
      ed: Math.max(0, attack.ed + fields.ed.value),
      ap: Math.max(0, attack.ap - fields.ap.value), // the system stores AP as a negative number
      die: die.map((_, i) => die[Math.min(i + rad + addValue, 5)]) // Rad adds to the roll, up to a 6
    }
  };
}

// range is "medium" or "short" and only matters for ranged weapons
export function readWeapon(attacker, weapon, defender, { range = "medium", mob = 0 } = {}) {
  const { system } = weapon;
  const { actor } = attacker;
  const { target } = defender;
  const melee = system.isMelee;
  const short = !melee && range === "short";
  const skill = melee ? "weaponSkill" : "ballisticSkill";
  const trait = name => system.traits.has(name);

  const dice = {
    [SKILL_NAMES[skill]]: actor.system.skills[skill].total,
    "from weapon": (system.attack?.base ?? 0) + (system.attack?.bonus ?? 0),
    "from WAAAGH!": trait("waaagh!") && actor.hasKeyword("ORK") ? 1 : 0,
    "for target size": target.sizeBonus,
    [`from Mob of ${mob}`]: mobBonus(mob),
    "for short range": short ? 1 : 0
  };

  const attack = readDamage(system, actor.system.advances?.rank ?? 0);
  // Warp Weapons do at least the target's Resilience, minus 4
  if (trait("warpWeapons")) attack.damage = Math.max(attack.damage, target.resilience - 4);
  if (short && trait("melta")) attack.die = BRUTAL_DIE;
  if (short) attack.ed += rating(trait("rapidFire"));
  if (melee && system.damage.attribute) attack.damage += actor.system.attributes[system.damage.attribute].total;

  if (trait("force")) {
    const willpower = actor.system.attributes.willpower.total;
    attack.damage += actor.hasKeyword("PSYKER") ? Math.ceil(willpower / 2) : -2;
  }

  // Blast weapons are aimed at a point (DN 3) and can't Shift for damage
  attack.noShift = !!trait("blast");
  const dn = {
    ...(trait("blast") ? { "Blast": 3 } : { "Defence": target.defence }),
    "Parry": melee && target.parry ? 1 : 0,
    "Unwieldy": rating(trait("unwieldy")),
    "Heavy": rating(trait("heavy")) > actor.system.attributes.strength.total ? 2 : 0
  };
  return finish(attacker, defender, weapon, attack, { dice, dn, kind: "weapon", skill, range: melee ? null : range });
}

// A power's DN is a number, or a formula such as "@combat.defence.total" that uses the target's stats
function powerDn(dn, target) {
  if (Number(dn)) return Number(dn);
  try {
    return Roll.safeEval(Roll.replaceFormulaData(dn, target.actor.getRollData())) || target.target.defence;
  } catch {
    return target.target.defence;
  }
}

// Powers are cast at the Bound level, and spare Exalted Icons go into the best damage option under Potency
export function readPower(attacker, power, defender) {
  const { system } = power;
  const options = (system.potency?.list ?? []).map(({ cost, property, value, single }) => ({
    cost: cost || 1, once: !!single,
    ed: property === "damage.ed.value" ? Number(value) || 0 : 0,
    mortal: /mortal/.test(property ?? "") ? Number(value) || 0 : 0
  }));
  const attack = {
    ...readDamage(system, 0),
    potency: options.find(o => o.mortal) ?? options.find(o => o.ed) ?? { cost: 1, ed: 0, mortal: 0 }
  };
  const dice = { [SKILL_NAMES.psychicMastery]: attacker.actor.system.skills.psychicMastery.total };
  const dn = { "to cast": powerDn(system.dn, defender) };
  return finish(attacker, defender, power, attack, { dice, dn, kind: "power", skill: "psychicMastery" });
}

// Abilities either roll to hit, or just happen (such as exploding on death)
export function readAbility(attacker, ability, defender) {
  const { system } = ability;
  const { test, traits } = system;
  const { skills } = attacker.actor.system;
  const attack = readDamage(system, attacker.actor.system.advances?.rank ?? 0);
  if (!test?.self) return { attack: { ...attack, pool: 0, certain: true }, dice: {}, dn: {}, talents: { used: [], optional: [] } };

  const skill = skills[test.specification] ? test.specification : system.isMelee ? "weaponSkill" : "ballisticSkill";
  const dn = { "to hit": traits.has("blast") ? 3 : test.dn || defender.target.defence };
  attack.noShift = !!traits.has("blast");
  const dice = { [game.wng.config.skills[skill] ?? "Skill"]: skills[skill].total };
  return finish(attacker, defender, ability, attack, { dice, dn, kind: "ability", skill });
}
