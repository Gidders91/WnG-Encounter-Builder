// Pure dice maths. Nothing in this file touches Foundry.

// The danger rules. Change these numbers to tune the tool.
const RULES = {
  // Each Threat should have this chance to cause this many Wounds, and last no more than this many rounds
  adversary: { wounds: 2, chance: 0.35, rounds: 3 },
  elite: { wounds: 1, chance: 0.25, rounds: 2 },
  fightBack: 0.25, // each Agent should have this chance to cause 1+ Wound
  extreme: 0.5, // chance that one enemy, attacking once a round, takes an Agent down within two rounds
  high: 0.25,   // the same, for the level below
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
  const one = Array(Math.max(...faces) + 1).fill(0);
  for (const icons of faces) one[icons] += 1 / 6;
  let totals = [1];
  for (let i = 0; i < dice; i++) totals = combine(totals, one);
  return totals;
}

// Chance of each total for a damage formula: "1d3 + 2" gives [0, 0, 0, 1/3, 1/3, 1/3]
export function formulaChances(formula) {
  let totals = [1];
  for (const [, count, sides, flat] of String(formula ?? "").matchAll(/(\d*)d(\d+)|(\d+)/gi)) {
    if (flat) totals = [...Array(Number(flat)).fill(0), ...totals];
    else for (let i = 0; i < (Number(count) || 1); i++) totals = combine(totals, [0, ...Array(Number(sides)).fill(1 / sides)]);
  }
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
 * attack: { pool, dn, damage, ed, ap, die, noShift, rending, mortal, potency, certain }
 *   mortal:  chance of each number of Mortal Wounds, from formulaChances
 *   potency: what a psychic power buys with spare Exalted Icons, { cost, ed, mortal, once }
 *   certain: true for effects that need no roll to hit
 * target: { resilience, armour, invulnerable, advancedArmour, soaksMortal }
 */
export function attackOdds(attack, target) {
  const key = JSON.stringify([attack, target]);
  if (remembered.size > 50000) remembered.clear();
  if (!remembered.has(key)) remembered.set(key, workOutOdds(attack, target));
  return remembered.get(key);
}
const remembered = new Map(); // the same sums come up a lot, so keep the answers

function workOutOdds(attack, target) {
  const { damage, ed = 0, ap = 0, die = NORMAL_DIE, noShift = false, rending = 0, mortal = [1] } = attack;
  const pool = attack.certain ? 0 : Math.min(attack.pool, 200); // keeps silly Mob sizes from breaking the sums
  const dn = attack.certain ? 0 : attack.dn;
  const potency = attack.potency ?? { cost: 1, ed: 1, mortal: 0 }; // a weapon Shifts for +1 ED each

  // Step 1: chance of hitting with each number of Shifts. Every spare 6 is Shifted.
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
  const results = new Map(); // every way it can hit, as { wounds, mortal, p }
  let hit = 0;
  shiftChance.forEach((p, shifts) => {
    hit += p;

    let totalAp = target.invulnerable ? 0 : ap + (shifts ? rending : 0);
    if (target.advancedArmour) totalAp = Math.min(totalAp, target.armour ?? 0);
    const resilience = Math.max(1, target.resilience - totalAp);

    const bought = Math.min(potency.once ? 1 : Infinity, Math.floor(shifts / potency.cost));
    rollTotals(ed + bought * potency.ed, die).forEach((q, icons) => {
      const wounds = Math.max(0, damage + icons - resilience);
      mortal.forEach((r, extra) => {
        const mortalWounds = extra + bought * potency.mortal;
        // Someone who can soak Mortal Wounds treats them like any others
        const result = target.soaksMortal ? { wounds: wounds + mortalWounds, mortal: 0 } : { wounds, mortal: mortalWounds };
        addResult(results, `${result.wounds} ${result.mortal}`, { ...result, p: p * q * r });
      });
    });
  });

  const totals = []; // totals[n] = chance of hitting and causing n Wounds of either kind
  for (const { wounds, mortal, p } of results.values()) totals[wounds + mortal] = (totals[wounds + mortal] ?? 0) + p;

  return {
    hit,                                                          // chance of hitting
    onHit: Array.from(totals, p => hit ? (p ?? 0) / hit : 0),     // chance of each number of Wounds, once it hits
    average: totals.reduce((sum, p, n) => sum + p * n, 0),        // average Wounds, misses included
    results: [...results.values()]
  };
}

// Add a result to the list, or just its chance if the same one is already there
function addResult(results, key, result) {
  const same = results.get(key);
  if (same) same.p += result.p;
  else results.set(key, result);
}

// Every way an attack can go after a Determination roll, as { taken, shock, p }. Misses are left out.
// Each Icon turns a Wound into Shock. Only some targets can soak Mortal Wounds.
function afterDetermination(odds, dice) {
  if (!soakedOdds.has(odds)) soakedOdds.set(odds, {});
  return soakedOdds.get(odds)[dice] ??= workOutSoak(odds, dice);
}
const soakedOdds = new WeakMap(); // remembered for each set of odds, by the number of dice

function workOutSoak(odds, dice) {
  const results = new Map();
  rollTotals(dice).forEach((q, icons) => odds.results.forEach(({ wounds, mortal, p }) => {
    const shock = Math.min(wounds, icons);
    const taken = wounds - shock + mortal;
    addResult(results, `${taken} ${shock}`, { taken, shock, p: p * q });
  }));
  return [...results.values()];
}

// Chance that one attack hits and causes at least this many Wounds
export function chanceToWound(odds, wounds) {
  return odds.hit * odds.onHit.slice(wounds).reduce((sum, p) => sum + p, 0);
}

// Chance that one attack a round leaves an Agent Dying within two rounds (Wounds go over the maximum). Misses count.
// They roll Determination every time, until their Shock goes over its maximum and they're Exhausted.
export function chanceToDrop(odds, { maxWounds, maxShock = 0, determination = 0 }) {
  const rolling = afterDetermination(odds, determination);
  const exhausted = afterDetermination(odds, 0);
  const missed = { taken: 0, shock: 0, p: 1 - odds.hit };
  const atLeast = (results, needed) => results.reduce((sum, { taken, p }) => taken >= needed ? sum + p : sum, 0);
  const needed = maxWounds + 1;
  return [missed, ...rolling].reduce((sum, { taken, shock, p }) => sum + p * (taken >= needed ? 1
    : atLeast(shock > maxShock ? exhausted : rolling, needed - taken)), 0);
}

// How lethal an attack is to an Agent: 2 is Extreme, 1 is High, 0 is neither
export function lethality(odds, target) {
  const chance = chanceToDrop(odds, target);
  return chance >= RULES.extreme ? 2 : chance >= RULES.high ? 1 : 0;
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

// Can an Agent hurt this Threat often enough to fight back?
export const fightsBack = odds => chanceToWound(odds, 1) >= RULES.fightBack;

// Average Wounds that Determination turns into Shock, for one attack
export function averageSoak(odds, dice) {
  return afterDetermination(odds, dice).reduce((sum, { shock, p }) => sum + shock * p, 0);
}

/**
 * Average time to drop something, in rounds. Not rounded, so times can be added up.
 * soaked is how many of those Wounds become Shock each round. That stops once Shock goes over its maximum.
 */
export function timeToDrop(maxWounds, wounds, soaked = 0, maxShock = 0) {
  const needed = maxWounds + 1;
  if (wounds <= 0) return Infinity;
  if (soaked <= 0) return needed / wounds;
  const soaking = (maxShock + 1) / soaked; // how long it can keep turning Wounds into Shock
  const taken = (wounds - soaked) * soaking;
  return taken >= needed ? needed / (wounds - soaked) : soaking + (needed - taken) / wounds;
}
