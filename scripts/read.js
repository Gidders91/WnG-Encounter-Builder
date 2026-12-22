// Turns Foundry actors, weapons and powers into the plain numbers maths.js needs.
import { NORMAL_DIE, BRUTAL_DIE, mobBonus, formulaChances } from "./maths.js";
import { rollScripts, applyTalents } from "./talents.js";

const SIZE_BONUS = { large: 1, huge: 2, gargantuan: 3 };
const SKILL_NAMES = { weaponSkill: "Weapon Skill", ballisticSkill: "Ballistic Skill", psychicMastery: "Psychic Mastery" };

// "1d3" becomes 2, "2" becomes 2, empty becomes 0
const average = formula => Math.round(formulaChances(formula).reduce((sum, p, n) => sum + p * n, 0));
const rating = trait => parseInt(trait?.rating) || 0;

export function readTarget(actor) {
  const { defence, resilience, wounds, size } = actor.system.combat;
  return {
    defence: defence.total,
    resilience: resilience.total,
    armour: resilience.armour ?? 0,
    invulnerable: !!resilience.invulnerable,
    advancedArmour: game.settings.get("wrath-and-glory", "advancedArmour"),
    maxWounds: wounds.max,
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
    bonusDn: 0,
    die: traits.has("brutal") ? BRUTAL_DIE : NORMAL_DIE
  };
}

export const canWound = ({ damage }) => !!damage?.enabled && [
  damage.base, damage.bonus, damage.ed.base, damage.ed.bonus, average(damage.ed.dice),
  average(damage.otherDamage?.mortal), average(damage.otherDamage?.wounds)
].some(n => n > 0);

// Add up the dice, then let talents change the attack. The arguments copy what scripts see in the system's roll window.
function finish(attacker, defender, item, attack, dice, { kind, skill, range = null }) {
  const { actor } = attacker;
  const target = defender.actor;
  const pool = Object.values(dice).reduce((sum, n) => sum + n, 0);
  const attribute = actor.system.skills[skill].attribute;
  const args = {
    actor, target, item, skill, attribute, [kind]: item, tier: target.system.advances?.tier,
    data: { actor, item, skill, attribute, [kind]: item, targets: [{ actor: target }], scripts: [], modifiers: {} },
    context: { flags: {} }, flags: {}, options: {}, userEntry: {},
    fields: {
      pool, range, wrath: 1, difficulty: 0, icons: 0, damage: 0, ed: { value: 0, dice: "" }, ap: { value: 0, dice: "" },
      damageDice: { values: { ones: 0, twos: 0, threes: 0, fours: 1, fives: 1, sixes: 2 }, addValue: 0 },
      distance: null, aim: false, charging: false, surprise: false, salvo: "", level: "bound", calledShot: { size: "" }
    }
  };
  const talents = applyTalents([...attacker.attackScripts, ...attacker.itemScripts.get(item), ...defender.defenceScripts], args);
  for (const used of talents.used) dice[`from ${used.name}`] = used.dice;

  const { fields } = args;
  const faces = Object.values(fields.damageDice.values);
  return {
    dice, talents,
    attack: {
      ...attack,
      pool: Math.max(0, fields.pool),
      damage: attack.damage + fields.damage,
      ed: Math.max(0, attack.ed + fields.ed.value),
      ap: Math.max(0, attack.ap - fields.ap.value), // the system stores AP as a negative number
      bonusDn: attack.bonusDn + fields.difficulty,
      die: attack.die.map((icons, i) => icons + faces[i] - NORMAL_DIE[i])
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

  // Every source of dice, so the window can show where a roll comes from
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
  attack.bonusDn = rating(trait("unwieldy")) + (melee && target.parry ? 1 : 0);
  if (short && trait("melta")) attack.die = BRUTAL_DIE;
  if (short) attack.ed += rating(trait("rapidFire"));
  if (rating(trait("heavy")) > actor.system.attributes.strength.total) attack.bonusDn += 2;
  if (melee && system.damage.attribute) attack.damage += actor.system.attributes[system.damage.attribute].total;

  // Rad adds to every Extra Damage die, up to a 6
  const rad = rating(trait("rad"));
  if (rad) attack.die = attack.die.map((_, i, die) => die[Math.min(i + rad, 5)]);

  if (trait("force")) {
    const willpower = actor.system.attributes.willpower.total;
    attack.damage += actor.hasKeyword("PSYKER") ? Math.ceil(willpower / 2) : -2;
  }

  // Blast weapons are aimed at a point (DN 3) and can't Shift for damage
  if (trait("blast")) {
    attack.dn = 3;
    attack.noShift = true;
  }
  return finish(attacker, defender, weapon, attack, dice, { kind: "weapon", skill, range: melee ? null : range });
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
    dn: powerDn(system.dn, defender),
    potency: options.find(o => o.mortal) ?? options.find(o => o.ed) ?? { cost: 1, ed: 0, mortal: 0 }
  };
  const dice = { [SKILL_NAMES.psychicMastery]: attacker.actor.system.skills.psychicMastery.total };
  return finish(attacker, defender, power, attack, dice, { kind: "power", skill: "psychicMastery" });
}

// Abilities either roll to hit, or just happen (such as exploding on death)
export function readAbility(attacker, ability, defender) {
  const { system } = ability;
  const { test, traits } = system;
  const attack = readDamage(system, attacker.actor.system.advances?.rank ?? 0);
  if (!test?.self) return { attack: { ...attack, pool: 0, certain: true }, dice: {}, talents: { used: [], optional: [] } };

  const skill = test.type === "skill" ? test.specification : system.isMelee ? "weaponSkill" : "ballisticSkill";
  attack.dn = traits.has("blast") ? 3 : test.dn || defender.target.defence;
  attack.noShift = !!traits.has("blast");
  const dice = { [game.wng.config.skills[skill] ?? "Skill"]: attacker.actor.system.skills[skill].total };
  return finish(attacker, defender, ability, attack, dice, { kind: "ability", skill });
}
