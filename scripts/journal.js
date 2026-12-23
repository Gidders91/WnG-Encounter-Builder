// Writes an encounter to a journal page, for use on game night.
import { finishedHazards } from "./hazards.js";

const escape = text => foundry.utils.escapeHTML(String(text));
const list = items => `<ul>${items.map(item => `<li>${item}</li>`).join("")}</ul>`;
const table = (headings, rows) => `<table><thead><tr>${headings.map(h => `<th>${h}</th>`).join("")}</tr></thead>
<tbody>${rows.map(row => `<tr>${row.map(cell => `<td>${cell}</td>`).join("")}</tr>`).join("")}</tbody></table>`;

const howMany = ({ count, mob }) => mob > 1 ? `${count} ${count > 1 ? "Mobs" : "Mob"} of ${mob}` : count;
const inRounds = ({ wounds, rounds }) => `${wounds} a round, down in round ${rounds}`;

async function writePage(encounter, { enemies, danger, notes }) {
  const hazards = await finishedHazards(encounter.hazards);
  const objectives = encounter.objectives.filter(Boolean);
  const risks = encounter.risks.filter(Boolean);
  const sections = {
    "Objectives": objectives.length && list(objectives.map(escape)),
    "Risks": risks.length && list(risks.map(escape)),
    "Enemies": enemies.length && table(["Threat", "Role", "How many", "Rounds to drop", "Speed"], enemies.map(e =>
      [e.missing ? escape(e.name) : `@UUID[${e.uuid}]{${escape(e.name)}}`, e.role ?? "-", howMany(e), e.rounds ?? "-", e.speed ?? "-"])),
    "Watch for": notes.length && list(notes.map(n => `<strong>${n.tag}:</strong> ${escape(n.names)}`)),
    "Danger": danger && `${table(["Agent", "Wounds", "If enemies spread out", "If they all attack this Agent"], danger.agents.map(a =>
      [escape(a.name), a.maxWounds, inRounds(a.spread), inRounds(a.focused)]))}<p>Average Wounds, if no enemies fall.</p>`,
    "Hazards": hazards.length && hazards.map(h => `<h3>${escape(h.name)}</h3>${h.plain}`).join("")
  };
  return Object.entries(sections).filter(([, html]) => html).map(([title, html]) => `<h2>${title}</h2>${html}`).join("");
}

async function findJournal(uuid) {
  try {
    return uuid ? await fromUuid(uuid) : null;
  } catch {
    return null;
  }
}

// Make the page, or replace the one made before. Gives the journal's link, so the encounter can remember it.
export async function makeJournal(encounter, view) {
  const old = await findJournal(encounter.journal);
  if (old?.pages.size) {
    const replace = await foundry.applications.api.DialogV2.confirm({
      window: { title: "Replace the journal page?" }, rejectClose: false,
      content: "<p>This encounter already has a journal page. Replacing it loses any notes you've typed on it.</p>"
    });
    if (!replace) return old.uuid;
  }

  const page = { name: encounter.name, text: { format: CONST.JOURNAL_ENTRY_PAGE_FORMATS.HTML, content: await writePage(encounter, view) } };
  const [first] = old?.pages.contents ?? [];
  if (first) {
    await old.update({ name: encounter.name });
    await first.update(page);
  }
  const journal = first ? old : await JournalEntry.create({ name: encounter.name, pages: [{ ...page, type: "text" }] });
  journal.sheet.render({ force: true });
  return journal.uuid;
}
