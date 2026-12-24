// Writes an encounter to its own page in the "Encounters" journal, for use on game night.
import { finishedHazards } from "./hazards.js";
import { escape, paragraphs, withName } from "./html.js";
import { specialRules, ruleKey } from "./notes.js";

const JOURNAL = "Encounters";

const link = ({ uuid, name }) => `@UUID[${uuid}]{${escape(name)}}`;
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

// Each Adversary then each Elite, with its special rules underneath.
// A rule several of them have is only written out in full the first time.
function watchFor(enemies) {
  const leaders = new Map(enemies.filter(e => !e.missing && !e.isTroop).map(e => [e.uuid, e]));
  const isElite = enemy => enemy.role === "Elite";
  const written = new Set();
  const write = rule => {
    const key = ruleKey(rule);
    const text = written.has(key) ? "" : rule.text;
    written.add(key);
    return withName(rule.title, text);
  };
  return [...leaders.values()].sort((a, b) => isElite(a) - isElite(b)).flatMap(enemy => {
    const { actor, agents } = enemy.result;
    const counted = agents.flatMap(a => a.attacks).flatMap(a => a.talents.used).filter(t => !t.owner).map(t => t.name);
    const rules = specialRules(actor, new Set(counted));
    return rules.length ? [`<p>${link(enemy)}</p>${list(rules.map(write))}`] : [];
  });
}

async function writePage(encounter, { enemies, danger }) {
  const objectives = encounter.objectives.filter(Boolean).map(text => paragraphs(escape(text)));
  const risks = encounter.risks.filter(Boolean).map(text => paragraphs(escape(text)));
  const hazards = await finishedHazards(encounter.hazards);
  const parts = [];
  const add = (heading, title, html) => parts.push(`<${heading}>${title}</${heading}>${html}`);

  if (objectives.length) add("h3", "Objectives", list(objectives));
  if (risks.length) add("h3", "Risks", list(risks));
  if (enemies.length) add("h3", "Threat Encounter", table([["Enemy Forces", 5]],
    ["Threat", "Role", "How many", "Rounds to drop", "Speed"],
    enemies.map(e => [e.missing ? escape(e.name) : link(e), e.role ?? "-", howMany(e), e.rounds ?? "-", e.speed ?? "-"])
  ));
  const watch = watchFor(enemies);
  if (watch.length) add("h4", "Watch for", list(watch));
  if (danger) parts.push(table([["Agents", 2], ["If enemies spread out", 2], ["If they all attack this Agent", 2]],
    ["Name", "Wounds", "Wounds a round", "Down in round", "Wounds a round", "Down in round"],
    danger.agents.map(a => [link(a), a.maxWounds, a.spread.wounds, a.spread.rounds, a.focused.wounds, a.focused.rounds])
  ));
  if (hazards.length) add("h3", "Hazards", hazards.map(({ name, plain }) => `${name ? `<h5>${escape(name)}</h5>` : ""}${paragraphs(plain)}`).join("\n"));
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
