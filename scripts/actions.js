// What each button in the window does. Foundry runs these with "this" set to the window.
import { forgetThreats, findThreat } from "./threats.js";
import { rollHazard, describeHazards } from "./hazards.js";
import { newEncounter, withThreat } from "./encounter.js";
import { makeJournal } from "./journal.js";

const uuidOf = target => target.closest("[data-uuid]").dataset.uuid;

export const actions = {
  setView(event, target) {
    return this.save({ view: target.dataset.view });
  },

  async openSheet(event, target) {
    const actor = await fromUuid(uuidOf(target));
    actor?.sheet.render(true);
  },

  // ---- Threats tab

  toggleDetails(event, target) {
    const uuid = uuidOf(target);
    const open = !this.opened.delete(uuid);
    if (open) this.opened.add(uuid);
    target.closest("tbody").querySelector(".tg-details").hidden = !open;
    target.setAttribute("aria-expanded", String(open));
  },

  setRole(event, target) {
    return this.save({ role: target.dataset.role });
  },

  setCall(event, target) {
    const calls = { ...this.filters.calls };
    if (target.dataset.call) calls[uuidOf(target)] = target.dataset.call;
    else delete calls[uuidOf(target)];
    return this.save({ calls });
  },

  allSources() {
    return this.save({ hiddenSources: [] });
  },

  noSources() {
    return this.save({ hiddenSources: [...this.element.querySelectorAll('[name="source"]')].map(box => box.value) });
  },

  rescan() {
    if (!this.loading) forgetThreats();
    return this.render();
  },

  addThreat(event, target) {
    const { name, troop } = target.dataset;
    const uuid = uuidOf(target);
    const mob = troop ? this.mobs.get(uuid) ?? 1 : 1;
    return this.saveEncounter({ threats: withThreat(this.encounter.threats, { uuid, name, mob }) });
  },

  // Show Troops that share a faction with this Threat
  async findTroops(event, target) {
    const leader = await findThreat(uuidOf(target));
    return this.save({ view: "threats", role: "T", include: "", like: { uuid: leader.actor.uuid, name: leader.actor.name } });
  },

  clearLike() {
    return this.save({ like: null, role: "" });
  },

  // ---- Encounter tab

  addEncounter() {
    return this.saveEncounter(newEncounter());
  },

  async deleteEncounter() {
    const { id, name } = this.encounter;
    const sure = await foundry.applications.api.DialogV2.confirm({
      window: { title: "Delete this encounter?" }, rejectClose: false,
      content: `<p>${foundry.utils.escapeHTML(name)} can't be brought back. Its journal page is kept.</p>`
    });
    return sure ? this.deleteEncounter(id) : null;
  },

  removeThreat(event, target) {
    return this.saveEncounter({ threats: this.encounter.threats.toSpliced(Number(target.dataset.index), 1) });
  },

  addLine(event, target) {
    const { list } = target.dataset;
    return this.saveEncounter({ [list]: [...this.encounter[list], ""] });
  },

  removeLine(event, target) {
    const { list, index } = target.dataset;
    return this.saveEncounter({ [list]: this.encounter[list].toSpliced(Number(index), 1) });
  },

  async makeJournal() {
    const journal = await makeJournal(this.encounter, await this.describeEncounter());
    return this.saveEncounter({ journal });
  },

  // ---- Hazards tab

  async rollHazards() {
    const hazards = [];
    for (let i = 0; i < this.hazardCount; i++) hazards.push(await rollHazard(this.filters.zone, hazards));
    return this.saveEncounter({ hazards: hazards.filter(Boolean) });
  },

  async addHazard() {
    const { hazards } = this.encounter;
    const hazard = await rollHazard(this.filters.zone, hazards);
    return hazard ? this.saveEncounter({ hazards: [...hazards, hazard] }) : null;
  },

  pickHazard(event, target) {
    return this.saveEncounter({ hazards: [...this.encounter.hazards, { zone: this.filters.zone, result: target.dataset.result }] });
  },

  // Roll again on the same table that Hazard came from
  async rerollHazard(event, target) {
    const { hazards } = this.encounter;
    const index = Number(target.dataset.index);
    const hazard = await rollHazard(hazards[index].zone, hazards);
    return hazard ? this.saveEncounter({ hazards: hazards.with(index, hazard) }) : null;
  },

  removeHazard(event, target) {
    return this.saveEncounter({ hazards: this.encounter.hazards.toSpliced(Number(target.dataset.index), 1) });
  },

  clearHazards() {
    return this.saveEncounter({ hazards: [] });
  },

  async whisperHazards() {
    const list = await describeHazards(this.encounter.hazards);
    const content = list.map(h => `<p><strong>${h.name}</strong> (${h.zone})</p>${h.plain}`).join("");
    return ChatMessage.create({ content, whisper: [game.user.id], speaker: { alias: "Battlezone Hazards" } });
  }
};
