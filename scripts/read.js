// Turns Foundry actors and weapons into the plain numbers maths.js needs.
import { NORMAL_DIE, BRUTAL_DIE, mobBonus } from "./maths.js";

const SIZE_BONUS = { large: 1, huge: 2, gargantuan: 3 };

// "1d3" becomes 2, "2" becomes 2, empty becomes 0
function average(formula) {
  const [, count, sides, flat] = String(formula ?? "").match(/^\s*(?:(\d*)d(\d+)|(\d+))/i) ?? [];
  if (sides) return Math.round((Number(count) || 1) * (Number(sides) + 1) / 2);
  return Number(flat) || 0;
}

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

// range is "medium" or "short" and only matters for ranged weapons
export function readAttack(actor, weapon, target, { range = "medium", mob = 0 } = {}) {
  const { system } = weapon;
  const melee = system.isMelee;
  const short = !melee && range === "short";
  const rank = actor.system.advances?.rank ?? 0;
  const total = part => (part.base ?? 0) + (part.bonus ?? 0) + (part.rank ?? 0) * rank;
  const trait = name => system.traits.has(name);

  // Every source of dice, so the window can show where a roll comes from
  const dice = {
    [melee ? "Weapon Skill" : "Ballistic Skill"]: actor.system.skills[melee ? "weaponSkill" : "ballisticSkill"].total,
    "from weapon": (system.attack?.base ?? 0) + (system.attack?.bonus ?? 0),
    "for target size": target.sizeBonus,
    [`from Mob of ${mob}`]: mobBonus(mob),
    "for short range": short ? 1 : 0
  };

  const attack = {
    dice,
    pool: Object.values(dice).reduce((sum, n) => sum + n, 0),
    damage: total(system.damage) + average(system.damage.otherDamage?.wounds),
    ed: total(system.damage.ed) + average(system.damage.ed.dice),
    ap: Math.abs(total(system.damage.ap)) + average(system.damage.ap.dice),
    mortal: average(system.damage.otherDamage?.mortal),
    rending: rating(trait("rending")),
    bonusDn: rating(trait("unwieldy")) + (melee && target.parry ? 1 : 0),
    die: trait("brutal") || (short && trait("melta")) ? BRUTAL_DIE : NORMAL_DIE
  };

  if (melee && system.damage.attribute) {
    attack.damage += actor.system.attributes[system.damage.attribute].total;
  }
  if (short) attack.ed += rating(trait("rapidFire"));
  if (rating(trait("heavy")) > actor.system.attributes.strength.total) attack.bonusDn += 2;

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
  return attack;
}
