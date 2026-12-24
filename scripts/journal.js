// Writes an encounter to its own page in the "Encounters" journal, for use on game night.
import { finishedHazards, nameHazard } from "./hazards.js";

const JOURNAL = "Encounters";

const escape = text => foundry.utils.escapeHTML(String(text));
const list = items => `<ul>${items.map(item => `<li>${item}</li>`).join("")}</ul>`;
const row = cells => cells.map(cell => `<td>${cell}</td>`).join("");

// The W&G system styles these classes like the tables in the books: a red title bar, then charcoal headings.
// titles is [text, columns wide] for each part of the bar.
const table = (titles, headings, rows) => `<div class="table-container tg-encounter-table"><table><tbody>
<tr class="table-header">${titles.map(([text, width]) => `<td colspan="${width}">${text}</td>`).join("")}</tr>
<tr class="table-col-header">${row(headings)}</tr>
${rows.map(cells => `<tr>${row(cells)}</tr>`).join("\n")}
</tbody></table></div>`;

const howMany = ({ count, mob }) => mob > 1 ? `${count} ${count > 1 ? "Mobs" : "Mob"} of ${mob}` : count;

async function writePage(encounter, { enemies, danger, notes }) {
  const objectives = encounter.objectives.filter(Boolean).map(escape);
  const risks = encounter.risks.filter(Boolean).map(escape);
  const hazards = await finishedHazards(encounter.hazards);
  const parts = [];
  const add = (heading, title, html) => parts.push(`<${heading}>${title}</${heading}>${html}`);

  if (objectives.length) add("h3", "Objectives", list(objectives));
  if (risks.length) add("h3", "Risks", list(risks));
  if (enemies.length) add("h3", "Enemies", table([["Enemy Forces", 5]],
    ["Threat", "Role", "How many", "Rounds to drop", "Speed"],
    enemies.map(e => [
      e.missing ? escape(e.name) : `@UUID[${e.uuid}]{${escape(e.name)}}`, e.role ?? "-", howMany(e), e.rounds ?? "-", e.speed ?? "-"
    ])));
  if (notes.length) add("h4", "Watch for", list(notes.map(n => `<strong>${n.tag}:</strong> ${escape(n.names)}`)));
  if (danger) add("h3", "Danger", table([["Agents", 2], ["If enemies spread out", 2], ["If they all attack this Agent", 2]],
    ["Agent", "Wounds", "Wounds a round", "Down in round", "Wounds a round", "Down in round"],
    danger.agents.map(a => [escape(a.name), a.maxWounds, a.spread.wounds, a.spread.rounds, a.focused.wounds, a.focused.rounds])
  ) + "<p>Average Wounds, if no enemies fall.</p>");
  if (hazards.length) add("h3", "Hazards", hazards.map(nameHazard).join(""));
  return parts.join("\n");
}

// Add a page named after the encounter, or replace the one that's there
export async function makePage(encounter, view) {
  const { name } = encounter;
  const journal = game.journal.getName(JOURNAL) ?? await JournalEntry.create({ name: JOURNAL });
  let page = journal.pages.getName(name);
  if (page) {
    const replace = await foundry.applications.api.DialogV2.confirm({
      window: { title: "Replace this page?" }, rejectClose: false,
      content: `<p>Your ${JOURNAL} journal already has a page called ${escape(name)}. Replacing it loses any notes you've typed on it.</p>`
    });
    if (!replace) return;
  }

  const text = { format: CONST.JOURNAL_ENTRY_PAGE_FORMATS.HTML, content: await writePage(encounter, view) };
  const title = { show: true, level: 2 };
  if (page) await page.update({ text, title });
  else {
    const sort = Math.max(0, ...journal.pages.map(p => p.sort)) + CONST.SORT_INTEGER_DENSITY; // goes last
    [page] = await journal.createEmbeddedDocuments("JournalEntryPage", [{ name, type: "text", text, title, sort }]);
  }
  await journal.sheet.render({ force: true });
  journal.sheet.goToPage(page.id);
}
