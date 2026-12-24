// The Encounter Builder window.
import * as maths from "./maths.js";
import { threatPacks, isLoaded, threatsIn, loadPacks, worldThreats, findThreat, matchTo, keywordsOf, readAgent, judge } from "./threats.js";
import { readFighter } from "./read.js";
import { describeRow, describeDetails } from "./rows.js";
import { listBattlezones, describeHazards, finishedHazards, listTable } from "./hazards.js";
import { OBJECTIVES, RISKS, newEncounter, countEnemies, describeEncounter } from "./encounter.js";
import { actions } from "./actions.js";

export const ID = "tg-wng-encounter-builder";
const LIMIT = 100; // most rows to show at once
const DEFAULTS = {
  view: "threats", party: null, tier: "auto", role: "", hiddenSources: ["world"], include: "", exclude: "",
  order: "fair", everyone: true, fightBack: true,
  like: null, // a leader to find Troops for, { uuid, name }
  calls: {},  // the GM's own verdicts, by Threat
  zone: "", hazardCount: 0 // 0 means one per Tier
};

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;
const options = (choices, chosen) => Object.entries(choices).map(([value, label]) => ({ value, label, selected: value === chosen }));

// "drukhari, kabal" becomes ["DRUKHARI", "KABAL"]
const words = text => text.toUpperCase().split(",").map(w => w.trim()).filter(Boolean);
const hasWord = (keywords, word) => keywords.some(k => k.includes(word));
const wholeNumber = text => Math.min(999, Math.max(1, parseInt(text) || 1));

const byName = (a, b) => a.actor.name.localeCompare(b.actor.name);
const ORDERS = {
  // Threatens the most Agents, who can fight back and drop it in time, with the fewest it could take down in two rounds
  fair: (a, b) => b.meets - a.meets || b.able - a.able || a.tooLong - b.tooLong || a.extremes - b.extremes || a.highs - b.highs || b.danger - a.danger || byName(a, b),
  deadly: (a, b) => b.extremes - a.extremes || b.highs - a.highs || b.danger - a.danger || byName(a, b)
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
    position: { width: 1280, height: 820 },
    actions
  };

  static PARTS = {
    frame: { template: `modules/${ID}/templates/frame.hbs`, scrollable: [".tg-agents"] },
    threats: { template: `modules/${ID}/templates/threats.hbs`, scrollable: [".tg-results", ".tg-source-list"] },
    hazards: { template: `modules/${ID}/templates/hazards.hbs`, scrollable: [".tg-results"] },
    encounter: { template: `modules/${ID}/templates/encounter.hbs`, scrollable: [".tg-results"] },
    tray: { template: `modules/${ID}/templates/tray.hbs` }
  };

  mobs = new Map();     // Mob size typed into each Troop's row
  opened = new Set();   // rows with Details showing
  against = 0;          // which Agent the open Details are about
  unfolded = new Set(); // which drop-downs are open
  found = null;         // the last search, as { ids of the Agents, results, failed }
  loading = false;      // true while reading compendiums
  #saved = null;        // every encounter, as { current, list }

  get filters() {
    return { ...DEFAULTS, ...game.settings.get(ID, "filters") };
  }

  // Kept here while the window is open, so quick changes never overwrite each other
  get saved() {
    if (!this.#saved) {
      const { current, list } = game.settings.get(ID, "encounters");
      this.#saved = list?.length ? { current, list: foundry.utils.deepClone(list) } : { list: [newEncounter()] };
    }
    return this.#saved;
  }

  get encounter() {
    const { current, list } = this.saved;
    return list.find(e => e.id === current) ?? list[0];
  }

  async _prepareContext(renderOptions) {
    const { filters } = this;
    const players = game.users.filter(u => !u.isGM && u.character).map(u => u.character.id);
    const chosen = filters.party ?? players;
    const agents = game.actors.filter(a => a.type === "agent")
      .map(actor => ({ ...readAgent(actor), img: actor.img, checked: chosen.includes(actor.id) }));
    const party = this.party = agents.filter(a => a.checked);
    const isMain = agent => agent.checked || players.includes(agent.id);

    const xp = party.length ? Math.round(party.reduce((sum, a) => sum + a.xp, 0) / party.length) : 0;
    const autoTier = maths.tierFromXp(xp);
    this.tier = filters.tier === "auto" ? autoTier : Number(filters.tier);

    return {
      filters,
      views: options({
        threats: "Threats", hazards: `Hazards (${this.encounter.hazards.length})`, encounter: `Encounter (${countEnemies(this.encounter)})`
      }, filters.view),
      mainAgents: agents.filter(isMain),
      otherAgents: agents.filter(a => !isMain(a)),
      tiers: options({ auto: `Tier ${autoTier} (${xp} XP)`, 1: "Tier 1", 2: "Tier 2", 3: "Tier 3", 4: "Tier 4", 5: "Tier 5" }, filters.tier),
      unfolded: Object.fromEntries([...this.unfolded].map(name => [name, true])),
      threats: filters.view === "threats" ? await this.#threatView(renderOptions) : null,
      hazards: filters.view === "hazards" ? await this.#hazardView() : null,
      encounter: filters.view === "encounter" ? await this.#encounterView() : null,
      tray: filters.view === "encounter" ? null : await this.#trayView()
    };
  }

  // Ticked compendiums that haven't been scanned yet
  get unread() {
    const { hiddenSources } = this.filters;
    return threatPacks().filter(({ id }) => !hiddenSources.includes(id) && !isLoaded(id));
  }

  // The ticked Agents, with everything needed to fight them. Read fresh each time, as Agents change.
  #readParty() {
    return this.party.map(agent => ({ ...agent, ...readFighter(agent.actor) }));
  }

  // keep skips the search, for changes that can't affect it, such as opening Details
  async #threatView({ keep }) {
    const { filters, tier } = this;
    const world = worldThreats();
    const sources = listSources(threatPacks(), world, filters.hiddenSources);
    const ticked = sources.filter(s => s.checked);
    const view = {
      sources, sourceSummary: ticked.length === 1 ? ticked[0].name : `${ticked.length} of ${sources.length} ticked`,
      roles: options({ "": "All", A: "Adversaries", E: "Elites", T: "Troops" }, filters.role),
      orders: options({ fair: "Fairest first", deadly: "Deadliest first" }, filters.order)
    };
    if (this.loading) return { ...view, loading: true };

    const pool = ticked.flatMap(s => s.id === "world" ? world : threatsIn(s.id));
    const party = this.#readParty();
    const leader = filters.like && await findThreat(filters.like.uuid);
    const ids = party.map(a => a.id).join();
    if (!keep || this.found?.ids !== ids) this.found = { ids, ...this.#search(pool, party, leader) };
    const { results, failed } = this.found;

    const against = Math.min(this.against, party.length - 1);
    const agents = party.map(({ name }, i) => ({ name, chosen: i === against }));
    const added = Object.groupBy(this.encounter.threats, t => t.uuid);

    // Mob sizes are applied after sorting, so a row stays put while you change its number
    const rows = results.slice(0, LIMIT).map(found => {
      const { uuid } = found.actor;
      const mob = this.mobs.get(uuid) ?? 1;
      const result = mob > 1 ? judge(found, party, { tier, mob, call: found.call }) : found;
      return {
        ...describeRow(result),
        details: this.opened.has(uuid) && describeDetails(result.agents[against]),
        added: added[uuid]?.reduce((sum, { count }) => sum + count, 0)
      };
    });

    // What to do when there's nothing to show yet
    const { unread } = this;
    const waiting = unread.reduce((sum, { ids }) => sum + ids.length, 0);
    const prompt = !party.length ? "Tick at least one Agent to begin."
      : !pool.length ? `Tick the Sources you want, then press Scan.${waiting ? ` The ones ticked now hold ${waiting} Threats.` : ""}` : "";

    return {
      ...view, failed, rows, prompt,
      unread: pool.length ? unread.map(({ name }) => name).join(", ") : "",
      agents, like: leader && filters.like.name,
      columns: party.length + 3,
      shown: rows.length, found: results.length, searched: pool.length > 0
    };
  }

  // Every Threat that suits the filters, best first
  #search(pool, party, leader) {
    const { filters, tier } = this;
    const include = words(filters.include);
    const exclude = words(filters.exclude);
    const match = leader ? matchTo(leader.actor, pool) : () => 1;

    const results = [];
    let failed = 0;
    for (const threat of party.length ? pool : []) {
      const suits = match(threat.actor);
      if (!suits) continue;
      const keywords = keywordsOf(threat.actor);
      if (!include.every(w => hasWord(keywords, w)) || exclude.some(w => hasWord(keywords, w))) continue;
      try {
        const result = judge(threat, party, { tier, mob: 1, call: filters.calls[threat.actor.uuid] });
        if (filters.role && result.role !== filters.role) continue;
        // Troops always show, because a bigger Mob can make any of them dangerous
        if (filters.everyone && result.role !== "T" && result.meets < party.length) continue;
        if (filters.fightBack && result.role !== "T" && result.able < party.length) continue;
        results.push({ ...result, suits });
      } catch (error) {
        failed++;
        console.warn(ID, `Could not read ${threat.actor.name}`, error);
      }
    }
    results.sort((a, b) => b.suits - a.suits || ORDERS[filters.order](a, b));
    return { results, failed };
  }

  async #hazardView() {
    const { zone, zones } = this;
    const { hazards } = this.encounter;
    const rows = zone ? await listTable(zone) : [];
    return {
      zones: options(zones, zone), zoneName: zones[zone],
      ownTable: zone?.startsWith("RollTable."), // one the GM can edit
      count: this.hazardCount,
      list: await describeHazards(hazards),
      table: rows.map(row => ({ ...row, taken: hazards.some(h => h.result === row.id) }))
    };
  }

  // The current encounter, worked out against the ticked Agents
  describeEncounter() {
    return describeEncounter(this.encounter, this.#readParty(), this.tier);
  }

  async #encounterView() {
    const { encounter } = this;
    const lines = (key, title, one, choices) => ({
      key, title, one, choices: Object.entries(choices).map(([label, text]) => ({ label, text })), lines: encounter[key]
    });
    return {
      ...await this.describeEncounter(),
      name: encounter.name,
      saved: options(Object.fromEntries(this.saved.list.map(e => [e.id, e.name])), encounter.id),
      lists: [lines("objectives", "Objectives", "an objective", OBJECTIVES), lines("risks", "Risks", "a risk", RISKS)],
      hazards: await finishedHazards(encounter.hazards),
      noParty: !this.party.length
    };
  }

  // What's in the encounter so far, shown while choosing Threats and Hazards
  async #trayView() {
    const { name, threats, hazards } = this.encounter;
    return {
      name,
      threats: threats.map(({ name, count, mob }) => `${count > 1 ? `${count} ` : ""}${name}${mob > 1 ? ` (Mob of ${mob})` : ""}`),
      hazards: (await finishedHazards(hazards)).map(h => h.name || "Unnamed Hazard"),
      empty: !threats.length && !hazards.length
    };
  }

  get zones() {
    return listBattlezones();
  }

  // The chosen Battlezone, or the first one if that's gone. Undefined if there are none.
  get zone() {
    const { zones, filters: { zone } } = this;
    return zone in zones ? zone : Object.keys(zones)[0];
  }

  get hazardCount() {
    return this.filters.hazardCount || this.tier;
  }

  async _onFirstRender(context, renderOptions) {
    await super._onFirstRender(context, renderOptions);
    this.element.addEventListener("change", ({ target }) => {
      if (target.dataset.edit) return this.#editEncounter(target);
      return target.name === "mob" ? this.#setMob(target) : this.#readForm();
    });
    // Save typing as it happens, in case the page is refreshed before the box is left
    const typed = foundry.utils.debounce(box => box.matches(":focus") && this.#editEncounter(box), 400);
    this.element.addEventListener("input", ({ target }) => {
      if (target.dataset.edit && target.matches("input[type=text], textarea")) typed(target);
    });
    // Remember open drop-downs, so ticking a box doesn't shut the list
    this.element.addEventListener("toggle", ({ target }) => {
      const { fold } = target.dataset;
      if (fold && target.isConnected) this.unfolded[target.open ? "add" : "delete"](fold);
    }, { capture: true });
    this.element.addEventListener("pointerdown", event => {
      const menu = this.element.querySelector(".tg-sources");
      if (!menu || event.target.closest(".tg-sources")) return;
      menu.open = false;
      this.unfolded.delete("sources"); // now, in case the click redraws the window first
    });
    this.element.addEventListener("dragstart", event => {
      const uuid = event.target.closest?.("[data-uuid]")?.dataset.uuid;
      if (uuid) event.dataTransfer.setData("text/plain", JSON.stringify({ type: "Actor", uuid }));
    });
  }

  // Read the ticked compendiums, showing progress
  async scan() {
    this.loading = true;
    try {
      await this.render();
      await loadPacks(this.unread, (done, total) => {
        const box = this.element?.querySelector(".tg-loading");
        if (!box) return;
        box.querySelector("progress").value = done / total;
        box.querySelector("span").textContent = `${done} of ${total}`;
      });
    } finally {
      this.loading = false; // or Scan would never work again
    }
    if (this.rendered) this.render();
  }

  #setMob(input) {
    this.mobs.set(input.closest("[data-uuid]").dataset.uuid, wholeNumber(input.value));
    return this.render({ keep: true });
  }

  // A box on the Encounter tab was changed
  #editEncounter({ value, dataset: { edit, index, list } }) {
    const { encounter } = this;
    if (edit === "open") {
      this.#saved = { ...this.saved, current: value };
      return this.#store();
    }
    if (edit === "count" || edit === "mob" || edit === "alone") {
      const number = wholeNumber(value);
      const changes = edit === "alone" ? { count: number, mob: 1 } : { [edit]: number }; // alone means not in a Mob
      return this.saveEncounter({ threats: encounter.threats.with(index, { ...encounter.threats[index], ...changes }) });
    }
    if (edit === "pick") return this.saveEncounter({ [list]: [...encounter[list], value] });
    // Typed text is saved without redrawing, so a click on the next thing isn't lost
    if (edit === "name") {
      const name = value.trim() || "New encounter";
      this.element.querySelector('[data-edit="open"]').selectedOptions[0].textContent = name;
      return this.saveEncounter({ name }, { redraw: false });
    }
    if (edit === "hazardName" || edit === "hazardText") {
      const part = edit === "hazardName" ? "name" : "text";
      return this.saveEncounter({ hazards: encounter.hazards.with(index, { ...encounter.hazards[index], [part]: value }) }, { redraw: false });
    }
    return this.saveEncounter({ [edit]: encounter[edit].with(index, value) }, { redraw: false });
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
      for (const name of ["everyone", "fightBack"]) changes[name] = boxes(name)[0].checked;
      changes.hiddenSources = boxes("source").filter(b => !b.checked).map(b => b.value);
    }
    return this.save(changes);
  }

  async save(changes) {
    await game.settings.set(ID, "filters", { ...this.filters, ...changes });
    return this.render();
  }

  // Change an encounter, which is the open one unless an id is given
  saveEncounter(changes, { id = this.encounter.id, redraw = true } = {}) {
    const { current, list } = this.saved;
    this.#saved = { current, list: list.map(e => e.id === id ? { ...e, ...changes } : e) };
    return this.#store(redraw);
  }

  addEncounter() {
    const encounter = newEncounter();
    this.#saved = { current: encounter.id, list: [...this.saved.list, encounter] };
    return this.#store();
  }

  deleteEncounter(id) {
    const list = this.saved.list.filter(e => e.id !== id);
    this.#saved = { current: null, list: list.length ? list : [newEncounter()] };
    return this.#store();
  }

  async #store(redraw = true) {
    await game.settings.set(ID, "encounters", this.#saved);
    return redraw ? this.render({ keep: true }) : null;
  }

  // Read the saved encounters afresh next time, in case they were changed on another computer
  _onClose(closeOptions) {
    super._onClose(closeOptions);
    this.#saved = null;
  }
}

let builder;

// Keep the Hazards tab up to date while the GM edits a roll table
const tableChanged = foundry.utils.debounce(() => {
  if (builder?.rendered && builder.filters.view === "hazards") builder.render();
}, 100);
for (const change of ["create", "update", "delete"]) {
  Hooks.on(`${change}RollTable`, tableChanged);
  Hooks.on(`${change}TableResult`, tableChanged);
}

export function openBuilder() {
  builder ??= new EncounterBuilder();
  return builder.render({ force: true });
}
