// The Encounter Builder window.
import * as maths from "./maths.js";
import { threatPacks, isLoaded, threatsIn, loadPacks, forgetThreats, worldThreats, keywordsOf, readAgent, judge } from "./threats.js";
import { readFighter } from "./read.js";
import { describeRow } from "./rows.js";
import { BATTLEZONES, rollHazard, describeHazards, listTable } from "./hazards.js";

export const ID = "tg-wng-encounter-builder";
const LIMIT = 100; // most rows to show at once
const DEFAULTS = {
  view: "threats", party: null, tier: "auto", role: "", hiddenSources: ["world"], include: "", exclude: "",
  order: "fair", everyone: true,
  calls: {},                                                     // the GM's own verdicts, by Threat
  zone: Object.keys(BATTLEZONES)[0], hazardCount: 0, hazards: [] // a count of 0 means one per Tier
};

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;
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
function listSources(packs, world, hidden) {
  return [{ id: "world", name: "Threats in this world", count: world.length }, ...packs.map(({ id, name, ids }) => ({ id, name, count: ids.length }))]
    .map(source => ({ ...source, checked: !hidden.includes(source.id) }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

class EncounterBuilder extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: "tg-encounter-builder",
    classes: ["tg-encounter-builder"],
    window: { title: "Encounter Builder", icon: "fa-solid fa-skull", resizable: true },
    position: { width: 1140, height: 800 },
    actions: {
      setView, openSheet, toggleDetails, rescan, setRole, allSources, noSources, setCall,
      rollHazards, addHazard, pickHazard, rerollHazard, removeHazard, clearHazards, whisperHazards
    }
  };

  static PARTS = {
    agents: { template: `modules/${ID}/templates/agents.hbs` },
    threats: { template: `modules/${ID}/templates/threats.hbs`, scrollable: [".tg-results", ".tg-source-list"] },
    hazards: { template: `modules/${ID}/templates/hazards.hbs`, scrollable: [".tg-results"] }
  };

  mobs = new Map();     // Mob size typed into each Troop's row
  opened = new Set();   // rows with Details showing
  unfolded = new Set(); // which drop-downs are open
  loading = false;      // true while reading compendiums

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
    this.tier = filters.tier === "auto" ? autoTier : Number(filters.tier);

    return {
      filters,
      views: options({ threats: "Threats", hazards: "Hazards" }, filters.view),
      mainAgents: agents.filter(isMain),
      otherAgents: agents.filter(a => !isMain(a)),
      tiers: options({ auto: `Tier ${autoTier}, from ${xp} XP`, 1: "Tier 1", 2: "Tier 2", 3: "Tier 3", 4: "Tier 4", 5: "Tier 5" }, filters.tier),
      unfolded: Object.fromEntries([...this.unfolded].map(name => [name, true])),
      threats: filters.view === "threats" ? await this.#threatView(party) : null,
      hazards: filters.view === "hazards" ? await this.#hazardView() : null
    };
  }

  async #threatView(agents) {
    const { filters, tier } = this;
    const world = worldThreats();
    const sources = listSources(threatPacks(), world, filters.hiddenSources);
    const ticked = sources.filter(s => s.checked);
    const view = {
      sources, sourceSummary: ticked.length === 1 ? ticked[0].name : `${ticked.length} of ${sources.length} ticked`,
      roles: options({ "": "All", T: "Troops", E: "Elites", A: "Adversaries" }, filters.role),
      orders: options({ fair: "Fairest first", deadly: "Deadliest first" }, filters.order)
    };
    // Show the window straight away, then read the compendiums. See _onRender.
    if (ticked.some(s => s.id !== "world" && !isLoaded(s.id))) return { ...view, loading: true };

    const pool = ticked.flatMap(s => s.id === "world" ? world : threatsIn(s.id));
    const party = agents.map(agent => ({ ...agent, ...readFighter(agent.actor) }));
    const include = words(filters.include);
    const exclude = words(filters.exclude);

    const results = [];
    let failed = 0;
    for (const threat of party.length ? pool : []) {
      const keywords = keywordsOf(threat.actor);
      if (!include.every(w => hasWord(keywords, w)) || exclude.some(w => hasWord(keywords, w))) continue;
      try {
        const result = judge(threat, party, { tier, mob: 1, call: filters.calls[threat.actor.uuid] });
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
        ...describeRow(mob > 1 ? judge(result, party, { tier, mob, call: result.call }) : result),
        open: this.opened.has(result.actor.uuid)
      };
    });

    return {
      ...view, failed, rows,
      party: party.map(a => a.name),
      columns: party.length + 5,
      shown: rows.length, found: results.length, searched: pool.length
    };
  }

  async #hazardView() {
    const { zone, hazards } = this.filters;
    const table = await listTable(zone);
    return {
      zones: options(BATTLEZONES, zone),
      missing: !table,
      zoneName: BATTLEZONES[zone],
      count: this.hazardCount, tier: this.tier,
      list: await describeHazards(hazards),
      table: table?.map(row => ({ ...row, taken: hazards.some(h => h.result === row.id) }))
    };
  }

  get hazardCount() {
    return this.filters.hazardCount || this.tier;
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
      const menu = this.element.querySelector(".tg-sources");
      if (menu && !event.target.closest(".tg-sources")) menu.open = false;
    });
    this.element.addEventListener("dragstart", event => {
      const uuid = event.target.closest?.("[data-uuid]")?.dataset.uuid;
      if (uuid) event.dataTransfer.setData("text/plain", JSON.stringify({ type: "Actor", uuid }));
    });
  }

  async _onRender(context, renderOptions) {
    await super._onRender(context, renderOptions);
    if (context.threats?.loading && !this.loading) this.#load();
  }

  async #load() {
    this.loading = true;
    const wanted = threatPacks().filter(({ id }) => !this.filters.hiddenSources.includes(id) && !isLoaded(id));
    await loadPacks(wanted, (done, total) => {
      const box = this.element?.querySelector(".tg-loading");
      if (!box) return;
      box.querySelector("progress").value = done / total;
      box.querySelector("span").textContent = `${done} of ${total}`;
    });
    this.loading = false;
    if (this.rendered) this.render();
  }

  #setMob(input) {
    const size = Math.max(1, parseInt(input.value) || 1);
    this.mobs.set(input.closest("[data-uuid]").dataset.uuid, size);
    return this.render();
  }

  // Save whatever is on screen. Each view only has some of the fields.
  #readForm() {
    const boxes = name => [...this.element.querySelectorAll(`[name="${name}"]`)];
    const changes = { party: boxes("party").filter(b => b.checked).map(b => b.value) };
    for (const name of ["tier", "order", "include", "exclude", "zone", "hazardCount"]) {
      const [field] = boxes(name);
      if (field) changes[name] = field.value;
    }
    if ("hazardCount" in changes) {
      const count = Math.max(0, Math.min(20, parseInt(changes.hazardCount) || 0));
      changes.hazardCount = count === this.tier ? 0 : count; // keep following the Tier unless it's been changed
    }
    if (boxes("everyone").length) {
      changes.everyone = boxes("everyone")[0].checked;
      changes.hiddenSources = boxes("source").filter(b => !b.checked).map(b => b.value);
    }
    return this.save(changes);
  }

  async save(changes) {
    await game.settings.set(ID, "filters", { ...this.filters, ...changes });
    return this.render();
  }
}

// Button clicks. Foundry runs these with "this" set to the window.
function setView(event, target) {
  return this.save({ view: target.dataset.view });
}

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

function setCall(event, target) {
  const calls = { ...this.filters.calls };
  const { uuid } = target.closest("[data-uuid]").dataset;
  if (target.dataset.call) calls[uuid] = target.dataset.call;
  else delete calls[uuid];
  return this.save({ calls });
}

function allSources() {
  return this.save({ hiddenSources: [] });
}

function noSources() {
  return this.save({ hiddenSources: [...this.element.querySelectorAll('[name="source"]')].map(box => box.value) });
}

function rescan() {
  if (!this.loading) forgetThreats();
  return this.render();
}

async function rollHazards() {
  const hazards = [];
  for (let i = 0; i < this.hazardCount; i++) hazards.push(await rollHazard(this.filters.zone, hazards));
  return this.save({ hazards: hazards.filter(Boolean) });
}

async function addHazard() {
  const { zone, hazards } = this.filters;
  const hazard = await rollHazard(zone, hazards);
  return hazard ? this.save({ hazards: [...hazards, hazard] }) : null;
}

function pickHazard(event, target) {
  const { zone, hazards } = this.filters;
  return this.save({ hazards: [...hazards, { zone, result: target.dataset.result }] });
}

// Roll again on the same table that Hazard came from
async function rerollHazard(event, target) {
  const { hazards } = this.filters;
  const index = Number(target.dataset.index);
  const hazard = await rollHazard(hazards[index].zone, hazards);
  return hazard ? this.save({ hazards: hazards.with(index, hazard) }) : null;
}

function removeHazard(event, target) {
  return this.save({ hazards: this.filters.hazards.toSpliced(Number(target.dataset.index), 1) });
}

function clearHazards() {
  return this.save({ hazards: [] });
}

async function whisperHazards() {
  const list = await describeHazards(this.filters.hazards);
  const content = list.map(h => `<p><strong>${h.name}</strong> (${h.zone})</p>${h.text}`).join("");
  return ChatMessage.create({ content, whisper: [game.user.id], speaker: { alias: "Battlezone Hazards" } });
}

let builder;
export function openBuilder() {
  builder ??= new EncounterBuilder();
  return builder.render({ force: true });
}
