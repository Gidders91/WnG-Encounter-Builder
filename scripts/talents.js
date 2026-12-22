// Works out what talents and abilities add to an attack.
// The system stores each one as a small script, such as "args.fields.pool += 2".
// We run the scripts that only do sums, and leave alone any that ask a question,
// roll dice, look at the map or change something.
const UNSAFE = /\bawait\b|dialog|canvas|token|counter|notif|abort|Roll\(|\.(update|create|delete|set|add|remove|run|apply)\w*\(/i;

const compiled = new Map(); // many Threats share the same scripts

function compile(script, text) {
  if (!text) return null;
  if (!compiled.has(text)) {
    let run = null;
    try {
      const code = script._handleScriptId(text); // swaps a "[Script.id]" for the system's real script
      if (!UNSAFE.test(code)) run = new Function("args", code);
    } catch { /* a broken script is the same as an unsafe one */ }
    compiled.set(text, run);
  }
  return compiled.get(text);
}

// Weapon traits are read in read.js, and conditions such as Prone only last for the current fight
const isTalent = ({ context: { effect }, options }) =>
  !effect?.flags?.["wrath-and-glory"]?.path && !effect?.isCondition && !options.defending;

// Every usable attack script on an actor or item
export function rollScripts(document) {
  return document.getScripts("dialog").filter(isTalent)
    .map(script => ({
      name: script.context.effect?.name ?? script.label,
      context: script.context,
      whenTargeted: !!script.options.targeter, // changes attacks made against its owner
      run: compile(script, script.script),
      hide: compile(script, script.options.hideScript),
      activate: compile(script, script.options.activateScript)
    }))
    .filter(script => script.run);
}

// What a script changed, such as { dice: 2, ED: 1 }
function findChanges(before, after) {
  const sumDice = ({ damageDice }) => Object.values(damageDice.values).reduce((sum, n) => sum + n, damageDice.addValue);
  const changes = {
    dice: after.pool - before.pool,
    DN: after.difficulty - before.difficulty,
    Damage: after.damage - before.damage,
    ED: after.ed.value - before.ed.value,
    AP: after.ap.value - before.ap.value,
    "Icons on damage dice": sumDice(after) - sumDice(before)
  };
  return Object.fromEntries(Object.entries(changes).filter(([, n]) => n));
}

/**
 * Apply every talent that is always on, and list the ones that depend on the situation.
 * args copies the parts of the system's roll window that scripts read. args.fields is changed.
 * Both lists returned hold { name, owner, changes }. The owner is only given for the target's talents.
 */
export function applyTalents(scripts, args) {
  const used = [];
  const optional = [];
  for (const { name, context, whenTargeted, run, hide, activate } of scripts) {
    const before = args.fields;
    args.fields = foundry.utils.deepClone(before);
    let alwaysOn = false;
    try {
      if (!hide?.call(context, args)) {
        alwaysOn = !!activate?.call(context, args);
        run.call(context, args);
        const changes = findChanges(before, args.fields);
        const owner = whenTargeted ? args.target.name : "";
        if (Object.keys(changes).length) (alwaysOn ? used : optional).push({ name, owner, changes });
      }
    } catch {
      alwaysOn = false; // it needs something we don't have, so leave it out
    }
    if (!alwaysOn) args.fields = before;
  }
  return { used, optional };
}
