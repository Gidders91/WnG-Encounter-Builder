// Pure dice maths. Nothing in this file touches Foundry.

// The rules we agreed. Change these numbers to tune the tool.
export const RULES = {
  adversary: { wounds: 2, chance: 0.35 },
  elite: { wounds: 1, chance: 0.25 },
  twoHit: 0.5,
  mob: [
    { label: "Serious", from: 0.5 },
    { label: "Threat", from: 0.25 },
    { label: "Nuisance", from: 0.1 },
    { label: "Chaff", from: 0 }
  ]
};

// Icons shown by a die rolling 1 to 6
export const NORMAL_DIE = [0, 0, 0, 1, 1, 2];
export const BRUTAL_DIE = [0, 0, 1, 1, 2, 2];

// How many ways to pick k dice from n
function choose(n, k) {
  let ways = 1;
  for (let i = 1; i <= k; i++) ways = ways * (n - k + i) / i;
  return ways;
}

// Combine two lists of chances, where list[x] is the chance of scoring x
function combine(a, b) {
  const out = Array(a.length + b.length - 1).fill(0);
  a.forEach((p, x) => b.forEach((q, y) => out[x + y] += p * q));
  return out;
}

// Chance of each total when rolling a number of dice
export function rollTotals(dice, faces = NORMAL_DIE) {
  const one = [0, 0, 0];
  for (const icons of faces) one[icons] += 1 / 6;
  let totals = [1];
  for (let i = 0; i < dice; i++) totals = combine(totals, one);
  return totals;
}

// Bonus dice a Mob adds to its attack: half its size, rounded up
export function mobBonus(size) {
  return size > 1 ? Math.ceil(size / 2) : 0;
}

// Characters earn 100 XP per Tier, so 484 XP plays like Tier 4
export function tierFromXp(xp) {
  return Math.min(5, Math.max(1, Math.floor(xp / 100)));
}

/**
 * Work out one attack against one target.
 * attack: { pool, damage, ed, ap, die, dn, bonusDn, noShift, rending, mortal }
 * target: { defence, resilience, armour, invulnerable, advancedArmour }
 */
export function attackOdds(attack, target) {
  const key = JSON.stringify([attack, target]);
  if (!remembered.has(key)) remembered.set(key, workOutOdds(attack, target));
  return remembered.get(key);
}
const remembered = new Map(); // the same sums come up a lot, so keep the answers

function workOutOdds(attack, target) {
  const { damage, ed = 0, ap = 0, die = NORMAL_DIE, noShift = false, rending = 0, mortal = 0 } = attack;
  const pool = Math.min(attack.pool, 200); // keeps silly Mob sizes from breaking the sums
  const dn = Math.max(1, (attack.dn ?? target.defence) + (attack.bonusDn ?? 0));

  // Step 1: chance of hitting with each number of Shifts.
  // Every spare 6 is Shifted into Extra Damage.
  const shiftChance = [];
  for (let sixes = 0; sixes <= pool; sixes++) {
    for (let singles = 0; singles <= pool - sixes; singles++) {
      const icons = sixes * 2 + singles;
      if (icons < dn) continue;
      const p = choose(pool, sixes) * choose(pool - sixes, singles)
        * (1 / 6) ** sixes * (1 / 3) ** singles * (1 / 2) ** (pool - sixes - singles);
      const shifts = noShift ? 0 : Math.min(sixes, Math.floor((icons - dn) / 2));
      shiftChance[shifts] = (shiftChance[shifts] ?? 0) + p;
    }
  }

  // Step 2: roll damage for each of those and compare it with Resilience.
  const wounds = []; // wounds[n] = chance of hitting and causing n Wounds
  let hit = 0;
  let shiftTotal = 0;
  shiftChance.forEach((p, shifts) => {
    hit += p;
    shiftTotal += p * shifts;

    let totalAp = target.invulnerable ? 0 : ap + (shifts ? rending : 0);
    if (target.advancedArmour) totalAp = Math.min(totalAp, target.armour ?? 0);
    const resilience = Math.max(1, target.resilience - totalAp);

    rollTotals(ed + shifts, die).forEach((q, icons) => {
      const n = Math.max(0, damage + icons - resilience) + mortal;
      wounds[n] = (wounds[n] ?? 0) + p * q;
    });
  });

  const onHit = Array.from(wounds, p => hit ? (p ?? 0) / hit : 0);
  const averageOnHit = onHit.reduce((sum, p, n) => sum + p * n, 0);
  return { hit, onHit, averageOnHit, average: averageOnHit * hit, shifts: hit ? shiftTotal / hit : 0 };
}

// Chance that one attack hits and causes at least this many Wounds
export function chanceToWound(odds, wounds) {
  return odds.hit * odds.onHit.slice(wounds).reduce((sum, p) => sum + p, 0);
}

// Chance that this many hits leaves the target Dying (Wounds go over the maximum)
export function chanceToDrop(odds, maxWounds, hits) {
  let totals = [1];
  for (let i = 0; i < hits; i++) totals = combine(totals, odds.onHit.length ? odds.onHit : [1]);
  return totals.slice(maxWounds + 1).reduce((sum, p) => sum + p, 0);
}

export function isExtreme(odds, maxWounds) {
  return chanceToDrop(odds, maxWounds, 2) >= RULES.twoHit;
}

// Troops are held to the Elite bar, which is also where a Mob becomes a "Threat"
export function ruleFor(role) {
  return role === "A" || role === "M" ? RULES.adversary : RULES.elite;
}

// Does this Threat reach the danger level we agreed for its role?
export function meetsBar(role, odds) {
  const rule = ruleFor(role);
  return chanceToWound(odds, rule.wounds) >= rule.chance;
}

export function mobLabel(odds) {
  const chance = chanceToWound(odds, 1);
  return RULES.mob.find(band => chance >= band.from).label;
}

// Average rounds to kill something, given the average Wounds the party deals each round
export function roundsToDrop(maxWounds, woundsPerRound) {
  return woundsPerRound > 0 ? Math.ceil((maxWounds + 1) / woundsPerRound) : Infinity;
}
