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

// Every usable attack script on an actor or item. Weapon traits are left out, because read.js handles those.
export function rollScripts(document) {
  return document.getScripts("dialog")
    .filter(script => !script.context.effect?.flags?.["wrath-and-glory"]?.path && !script.options.defending)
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

const summary = fields => ({
  dice: fields.pool, Damage: fields.damage, ED: fields.ed.value, AP: fields.ap.value, DN: fields.difficulty
});

// "+2 dice, +1 ED"
function describeChange(before, after) {
  const [old, now] = [summary(before), summary(after)];
  const parts = Object.keys(now).filter(key => now[key] !== old[key])
    .map(key => `${now[key] > old[key] ? "+" : ""}${now[key] - old[key]} ${key}`);
  if (JSON.stringify(before.damageDice) !== JSON.stringify(after.damageDice)) parts.push("better damage dice");
  return parts.join(", ");
}

/**
 * Apply every talent that is always on, and list the ones that depend on the situation.
 * args copies the parts of the system's roll window that scripts read. args.fields is changed.
 * Both lists returned hold { name, change, dice }.
 */
export function applyTalents(scripts, args) {
  const used = [];
  const optional = [];
  for (const { name, context, run, hide, activate } of scripts) {
    const before = args.fields;
    args.fields = foundry.utils.deepClone(before);
    let alwaysOn = false;
    try {
      if (!hide?.call(context, args)) {
        alwaysOn = !!activate?.call(context, args);
        run.call(context, args);
        const change = describeChange(before, args.fields);
        if (change) (alwaysOn ? used : optional).push({ name, change, dice: args.fields.pool - before.pool });
      }
    } catch {
      alwaysOn = false; // it needs something we don't have, so leave it out
    }
    if (!alwaysOn) args.fields = before;
  }
  return { used, optional };
}
