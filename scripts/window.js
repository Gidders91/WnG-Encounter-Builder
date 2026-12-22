// The Encounter Builder window.
import * as maths from "./maths.js";
import { ROLES, loadThreats, worldThreats, keywordsOf, readAgent, judge } from "./threats.js";

export const ID = "tg-wng-encounter-builder";
const LIMIT = 100; // most rows to show at once
const DEFAULTS = {
  party: null, tier: "auto", role: "", hiddenSources: ["world"], include: "", exclude: "",
  order: "fair", everyone: true
};

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;
const percent = chance => `${Math.round(chance * 100)}%`;
const options = (choices, chosen) => Object.entries(choices).map(([value, label]) => ({ value, label, selected: value === chosen }));

// "drukhari, kabal" becomes ["DRUKHARI", "KABAL"]
const words = text => text.toUpperCase().split(",").map(w => w.trim()).filter(Boolean);
const hasWord = (keywords, word) => keywords.some(k => k.includes(word));

const byName = (a, b) => a.actor.name.localeCompare(b.actor.name);
const ORDERS = {
  // Threatens the most Agents, with the fewest two-hit kills
  fair: (a, b) => b.meets - a.meets || a.extremes - b.extremes || b.danger - a.danger || byName(a, b),
  deadly: (a, b) => b.extremes - a.extremes || b.danger - a.danger || byName(a, b)
};

// Every place Threats come from, with how many it holds
function listSources(threats, hidden) {
  const sources = new Map([["world", { id: "world", name: "Threats in this world", count: 0 }]]);
  for (const { sourceId, source } of threats) {
    if (!sources.has(sourceId)) sources.set(sourceId, { id: sourceId, name: source, count: 0 });
    sources.get(sourceId).count++;
  }
  return [...sources.values()]
    .map(source => ({ ...source, checked: !hidden.includes(source.id) }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

// "39 (9 Weapon Skill + 30 from Mob of 60)"
function describeDice({ pool, dice }) {
  const parts = Object.entries(dice).filter(([, n]) => n).map(([label, n]) => `${n} ${label}`);
  return `${pool} (${parts.join(" + ")})`;
}

function describeAttack({ weapon, range, attack, dn, odds, extreme }, target) {
  return {
    weapon, range, extreme, dn,
    dice: describeDice(attack),
    damage: `${attack.damage} +${attack.ed} ED`,
    ap: target.invulnerable && attack.ap ? `-${attack.ap} (ignored)` : attack.ap ? `-${attack.ap}` : "0",
    hit: percent(odds.hit), one: percent(maths.chanceToWound(odds, 1)), two: percent(maths.chanceToWound(odds, 2)),
    drop: percent(maths.chanceToDrop(odds, target.maxWounds, 2))
  };
}

function describeRating(name, attack) {
  if (!attack) return null;
  const level = attack.extreme ? "extreme" : attack.meets ? "fair" : "weak";
  return { name, level, chance: percent(attack.chance), label: attack.extreme ? "Extreme" : attack.label };
}

function describeRow(result) {
  const { actor, role, rounds } = result;
  return {
    uuid: actor.uuid, name: actor.name, img: actor.img, source: result.source,
    role: ROLES[role] ?? "Unrated", isTroop: role === "T", mob: result.mob, speed: result.speed,
    rounds: rounds === null ? "-" : rounds > 20 ? "20+" : rounds,
    cells: result.agents.map(a => [describeRating("Melee", a.melee), describeRating("Ranged", a.ranged)].filter(Boolean)),
    agents: result.agents.map(({ agent, attacks }) => ({
      name: agent.name, target: agent.target, attacks: attacks.map(a => describeAttack(a, agent.target))
    })),
    abilities: result.abilities.join(", ") || "None",
    keywords: keywordsOf(actor).join(", ") || "None"
  };
}

class EncounterBuilder extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: "tg-encounter-builder",
    classes: ["tg-encounter-builder"],
    window: { title: "Encounter Builder", icon: "fa-solid fa-skull", resizable: true },
    position: { width: 1140, height: 800 },
    actions: { openSheet, toggleDetails, rescan, setRole, allSources, noSources }
  };

  static PARTS = {
    main: { template: `modules/${ID}/templates/window.hbs`, scrollable: [".tg-results", ".tg-source-list"] }
  };

  mobs = new Map();     // Mob size typed into each Troop's row
  opened = new Set();   // rows with Details showing
  unfolded = new Set(); // which drop-downs are open

  get filters() {
    return { ...DEFAULTS, ...game.settings.get(ID, "filters") };
  }

  async _prepareContext() {
    const { filters } = this;
    const players = game.users.filter(u => !u.isGM && u.character).map(u => u.character.id);
    const chosen = filters.party ?? players;
    const agents = game.actors.filter(a => a.type === "agent")
      .map(actor => ({ ...readAgent(actor), checked: chosen.includes(actor.id) }));
    const party = agents.filter(a => a.checked);
    const isMain = agent => agent.checked || players.includes(agent.id);

    const xp = party.length ? Math.round(party.reduce((sum, a) => sum + a.xp, 0) / party.length) : 0;
    const autoTier = maths.tierFromXp(xp);
    const tier = filters.tier === "auto" ? autoTier : Number(filters.tier);

    const everything = [...await loadThreats(), ...worldThreats()];
    const pool = everything.filter(t => !filters.hiddenSources.includes(t.sourceId));
    const sources = listSources(everything, filters.hiddenSources);
    const ticked = sources.filter(s => s.checked).length;
    const include = words(filters.include);
    const exclude = words(filters.exclude);

    const results = [];
    let failed = 0;
    for (const threat of party.length ? pool : []) {
      const keywords = keywordsOf(threat.actor);
      if (!include.every(w => hasWord(keywords, w)) || exclude.some(w => hasWord(keywords, w))) continue;
      try {
        const result = judge(threat, party, { tier, mob: 1 });
        if (filters.role && result.role !== filters.role) continue;
        // Troops always show, because a bigger Mob can make any of them dangerous
        if (filters.everyone && result.role !== "T" && result.meets < party.length) continue;
        results.push(result);
      } catch (error) {
        failed++;
        console.warn(ID, `Could not read ${threat.actor.name}`, error);
      }
    }
    results.sort(ORDERS[filters.order]);

    // Mob sizes are applied after sorting, so a row stays put while you change its number
    const rows = results.slice(0, LIMIT).map(result => {
      const mob = result.role === "T" ? this.mobs.get(result.actor.uuid) ?? 1 : 1;
      return {
        ...describeRow(mob > 1 ? judge(result, party, { tier, mob }) : result),
        open: this.opened.has(result.actor.uuid)
      };
    });

    return {
      filters, failed,
      party: party.map(a => a.name),
      columns: party.length + 5,
      mainAgents: agents.filter(isMain),
      otherAgents: agents.filter(a => !isMain(a)),
      roles: options({ "": "All", T: "Troops", E: "Elites", A: "Adversaries" }, filters.role),
      tiers: options({ auto: `Tier ${autoTier}, from ${xp} XP`, 1: "Tier 1", 2: "Tier 2", 3: "Tier 3", 4: "Tier 4", 5: "Tier 5" }, filters.tier),
      sources, sourceSummary: ticked === 1 ? sources.find(s => s.checked).name : `${ticked} of ${sources.length} ticked`,
      unfolded: { sources: this.unfolded.has("sources"), others: this.unfolded.has("others") },
      orders: options({ fair: "Fairest first", deadly: "Deadliest first" }, filters.order),
      rows,
      shown: rows.length,
      found: results.length,
      searched: pool.length
    };
  }

  async _onFirstRender(context, renderOptions) {
    await super._onFirstRender(context, renderOptions);
    this.element.addEventListener("change", event =>
      event.target.matches(".tg-mob input") ? this.#setMob(event.target) : this.#readForm());
    // Remember open drop-downs, so ticking a box doesn't shut the list
    this.element.addEventListener("toggle", ({ target }) => {
      const { fold } = target.dataset;
      if (fold && target.isConnected) this.unfolded[target.open ? "add" : "delete"](fold);
    }, { capture: true });
    this.element.addEventListener("pointerdown", event => {
      if (!event.target.closest(".tg-sources")) this.element.querySelector(".tg-sources").open = false;
    });
    this.element.addEventListener("dragstart", event => {
      const uuid = event.target.closest?.("[data-uuid]")?.dataset.uuid;
      if (uuid) event.dataTransfer.setData("text/plain", JSON.stringify({ type: "Actor", uuid }));
    });
  }

  #setMob(input) {
    const size = Math.max(1, parseInt(input.value) || 1);
    this.mobs.set(input.closest("[data-uuid]").dataset.uuid, size);
    return this.render();
  }

  #readForm() {
    const field = name => this.element.querySelector(`[name="${name}"]`);
    return this.save({
      party: [...this.element.querySelectorAll('[name="party"]:checked')].map(box => box.value),
      tier: field("tier").value,
      hiddenSources: [...this.element.querySelectorAll('[name="source"]:not(:checked)')].map(box => box.value),
      order: field("order").value,
      include: field("include").value,
      exclude: field("exclude").value,
      everyone: field("everyone").checked
    });
  }

  async save(changes) {
    await game.settings.set(ID, "filters", { ...this.filters, ...changes });
    return this.render();
  }
}

// Button clicks. Foundry runs these with "this" set to the window.
async function openSheet(event, target) {
  const actor = await fromUuid(target.closest("[data-uuid]").dataset.uuid);
  actor?.sheet.render(true);
}

function toggleDetails(event, target) {
  const { uuid } = target.closest("[data-uuid]").dataset;
  const open = !this.opened.delete(uuid);
  if (open) this.opened.add(uuid);
  target.closest("tbody").querySelector(".tg-details").hidden = !open;
  target.setAttribute("aria-expanded", String(open));
}

function setRole(event, target) {
  return this.save({ role: target.dataset.role });
}

function allSources() {
  return this.save({ hiddenSources: [] });
}

function noSources() {
  return this.save({ hiddenSources: [...this.element.querySelectorAll('[name="source"]')].map(box => box.value) });
}

async function rescan() {
  await loadThreats({ rescan: true });
  return this.render();
}

let builder;
export function openBuilder() {
  builder ??= new EncounterBuilder();
  return builder.render({ force: true });
}
