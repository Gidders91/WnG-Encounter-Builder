// The encounter being built: what gets saved, and the sums behind its danger table.
import { averageSoak, timeToDrop } from "./maths.js";
import { findThreat, judge } from "./threats.js";
import { describeRow, describeRounds } from "./rows.js";

// The GM can pick these or write their own. The risks are based on Rob Donoghue's article "Risks".
export const OBJECTIVES = {
  "Rescue": "Get someone out alive.",
  "Protect": "Keep a person or place safe.",
  "Hold": "Stand your ground until help arrives.",
  "Escape": "Get everyone out.",
  "Reach": "Get through to somewhere, whoever is in the way.",
  "Stop": "Interrupt something before it finishes.",
  "Take": "Seize something and leave with it.",
  "Capture": "Bring someone back alive.",
  "Behead": "Bring down the leader. The rest don't matter."
};
export const RISKS = {
  "Cost": "Winning uses up something they'll need later.",
  "Harm": "Someone gets hurt.",
  "Delay": "It takes too long, and something else moves on without them.",
  "Spillover": "Bystanders or somewhere nearby pay for it.",
  "Falls short": "It works, but not as well as they need.",
  "Exposure": "The enemy learns something about them.",
  "Confusion": "Someone comes away believing the wrong thing.",
  "Waste": "They only get one chance, and it could be spent on nothing."
};

export const newEncounter = () => ({
  id: foundry.utils.randomID(), name: "New encounter",
  threats: [],               // { uuid, name, count, mob }
  hazards: [],               // { zone, result } from a table, or { name, text }
  objectives: [], risks: []  // lines of text
});

// Add one Threat, or one more of a Threat that's already there with the same Mob size
export function withThreat(threats, { uuid, name, mob }) {
  const index = threats.findIndex(t => t.uuid === uuid && t.mob === mob);
  if (index < 0) return [...threats, { uuid, name, count: 1, mob }];
  return threats.with(index, { ...threats[index], count: threats[index].count + 1 });
}

export const countEnemies = ({ threats }) => threats.reduce((sum, { count, mob }) => sum + count * mob, 0);

// Average Wounds one enemy causes an Agent each turn with its best attack, and how many of those Determination soaks
function bestDamage({ agent, best }) {
  const [odds] = best.map(attack => attack.odds).sort((a, b) => b.average - a.average);
  return odds ? { wounds: odds.average, soaked: averageSoak(odds, agent.target.determination) } : { wounds: 0, soaked: 0 };
}

/**
 * Average { wounds, soaked } for each Agent a round: "focused" if every enemy attacks them,
 * and "spread" if the enemies share themselves out evenly.
 */
export function addUpDanger(enemies, party) {
  return party.map((agent, i) => {
    const focused = { wounds: 0, soaked: 0 };
    for (const { result, count } of enemies) {
      const { wounds, soaked } = bestDamage(result.agents[i]);
      focused.wounds += count * wounds;
      focused.soaked += count * soaked;
    }
    return { agent, focused, spread: { wounds: focused.wounds / party.length, soaked: focused.soaked / party.length } };
  });
}

const oneDecimal = n => (Math.round(n * 10) / 10).toFixed(1);

function describeDanger(enemies, party) {
  const danger = addUpDanger(enemies, party);
  // What gets through in the first round. Determination stops once Shock goes over its maximum.
  const taken = ({ wounds, soaked }, { maxShock }) => wounds - Math.min(soaked, maxShock + 1);
  const describe = (attacks, target) => ({
    wounds: oneDecimal(taken(attacks, target)),
    rounds: describeRounds(Math.ceil(timeToDrop(target.maxWounds, attacks.wounds, attacks.soaked, target.maxShock)))
  });
  return {
    agents: danger.map(({ agent, focused, spread }) => ({
      name: agent.name, uuid: agent.actor.uuid, maxWounds: agent.target.maxWounds,
      spread: describe(spread, agent.target), focused: describe(focused, agent.target)
    })),
    total: oneDecimal(danger.reduce((sum, { agent, spread }) => sum + taken(spread, agent.target), 0)),
    pool: party.reduce((sum, { target }) => sum + target.maxWounds, 0)
  };
}

// How long the party takes to drop the Elites and Adversaries. Troops are left out, because one attack can fell several.
function roundsToClear(enemies) {
  const leaders = enemies.filter(({ result }) => result.role !== "T");
  if (!leaders.length) return null;
  const time = leaders.reduce((sum, { result, count }) => sum + count * result.time, 0);
  return describeRounds(Math.ceil(time), leaders.some(({ result }) => result.atLeast));
}

// { Fear: "Archon, Haemonculus" }, from everything the numbers can't cover
function gatherNotes(enemies) {
  const notes = new Map();
  for (const { name, notes: list } of enemies) {
    for (const { tag } of list) if (tag !== "Other") notes.set(tag, (notes.get(tag) ?? new Set()).add(name));
  }
  return [...notes].map(([tag, names]) => ({ tag, names: [...names].join(", ") }));
}

// Everything the Encounter tab and the journal page show
export async function describeEncounter(encounter, party, tier) {
  const found = await Promise.all(encounter.threats.map(async (saved, index) => {
    const threat = await findThreat(saved.uuid);
    if (!threat) return { ...saved, index, missing: true };
    try {
      const result = judge(threat, party, { tier, mob: saved.mob });
      const row = describeRow(result);
      // At a Tier where these aren't Troops, everyone in the Mob fights alone
      return { ...row, index, result, count: row.isTroop ? saved.count : saved.count * saved.mob };
    } catch (error) {
      console.warn("Encounter Builder could not read", saved.name, error);
      return { ...saved, index, missing: true };
    }
  }));
  const enemies = found.filter(e => !e.missing);
  return {
    enemies: found,
    danger: party.length && enemies.length ? describeDanger(enemies, party) : null,
    clear: party.length ? roundsToClear(enemies) : null,
    notes: gatherNotes(enemies)
  };
}
