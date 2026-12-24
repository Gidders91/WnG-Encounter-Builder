# W&G Encounter Builder

A Foundry VTT module for *Wrath & Glory*. It compares your Agents with every Threat in your compendiums and shows how dangerous each one is, to help you create interesting and balanced encounters. 

The Encounter Builder also helps to introduce hazards, and objectives that revolve around more than just "eliminate all threats".

## Use

1. Open the **Actors** tab and press **Encounter Builder**.
2. Tick the Agents taking part. Party strength comes from the XP they have spent, but you can override it if planning for future encounters.
3. Tick the **Sources** you want, then press **Scan**. Fewer Sources is quicker. Each one is only read once, until you refresh Foundry.
4. Filter by role or keyword.
5. Type a **Mob** size into any Troop's row to see what that many of them can do.
6. Click an Agent's bars, or press **Details**, to see the dice, damage and odds behind them. You can switch between Agents there.
7. Drag a Threat onto the map to use it.

## Powers, abilities and talents

- **Psychic powers and abilities that cause Wounds** are rated like weapons. Powers are cast at the Bound level.
- **Talents that are always on** are included, both the Threat's and the Agent's. Details names them beside the dice, DN or damage they change.
- **Talents that depend on the situation**, such as charging or spending Ruin, are listed under each Agent with what they add, but not included.
- **Conditions** an Agent has right now, such as Prone, are ignored.
- **Everything else** is sorted by type (Fear, Healing, Conditions and so on) for you to judge. Use **Your call** in Details to mark a Threat as more or less dangerous than its numbers. The list and its order follow your call.

## Build an encounter

1. Press **Add** beside a Threat. For a Troop, set its **Mob** size first. The strip along the bottom shows what's in the encounter so far.
2. Open the **Encounter** tab to change how many there are and the size of each Mob.
3. Press **Find Troops** beside a leader to see Troops from the same faction, closest match first.
4. Read **Danger**. It shows the average Wounds each Agent takes a round, and when they'd go down, if enemies spread out and if they all attack that Agent.
5. Add **Objectives** and **Risks** from the lists, or write your own.
6. Press **Make journal page** to put it all in one place for game night. Each encounter gets its own page, under its own name, in a journal called **Encounters**. **Watch for** lists the Bonuses and Abilities of each Elite and Adversary, read from its sheet. A rule that several of them share is written out once, then listed by name.

Encounters save as you go, for your user only. The **Hazards** tab belongs to whichever encounter is open.

The danger table shows averages, not a verdict. It assumes no enemies fall, each attacks once a round, and Agents roll Determination until they're Exhausted. The Wounds shown are what gets through in the first round.

## Hazards

The **Hazards** tab rolls on Battlezone tables, about one Hazard per Tier. You can mix tables, reroll one, pick by hand, write a one-off, or whisper the list to yourself.

- **The book's tables** appear if you have the *Threat Assessment: Xenos* module turned on. None of its text is included here.
- **Your own tables:** press **New Hazard table**, give it a name and fill in the rows. It appears in the Battlezone list under that name. Blank rows are skipped.
- **Tables you already have:** drag any roll table into the **Battlezone Hazards** folder in Foundry's Roll Tables tab.

## Ratings

Each bar is an attack's chance of causing the Wounds below. Grey falls short, black is on target, and red is High or Extreme.

| Rating | Meaning |
|---|---|
| On target | An Adversary has at least a 35% chance to cause 2+ Wounds per attack. An Elite has at least a 25% chance to cause 1+ Wound. |
| Extreme | One enemy has at least a 50% chance of taking the Agent down within two rounds. Misses count, and so does Determination. |
| High | The same, but a 25% to 50% chance. |
| Chaff, Nuisance, Threat, Serious | Troops, by their chance to cause 1+ Wound: under 10%, 10%, 25% and 50%. |

Extreme and High replace the other labels, for Troops as well. A bigger **Mob** hits more often, so its rating climbs. **<1%** is a tiny chance, and **0%** means it can't happen.

Agents are assumed to roll **Determination** whenever they can. It turns Wounds into Shock until they're Exhausted, and only soaks Mortal Wounds for someone with a **Power Field**, or a talent or ability that says so. The chances to cause 1+ or 2+ Wounds are before Determination.

### Can the party fight back?

| | Meaning |
|---|---|
| Fights back | The Agent's surest weapon, power or ability has at least a 25% chance to cause 1+ Wound. |
| Struggles | It has less than that. |
| Rounds to drop | The average if every Agent makes their best attack once a round. It's red if an Elite would last over 2 rounds, or an Adversary over 3. |

Only equipped weapons count, unless an Agent has none equipped. Rounds to drop allows for an Adversary's own Determination. A **+**, such as 5+, means it never suffers Shock, or ignores it when it rolls, so it could roll Determination against every hit and last much longer. **Fairest first** looks at both sides of the fight. All of this is a guide, as one strong Agent can drop some Threats alone.

You can change these numbers at the top of `scripts/maths.js`.

## Not counted

An Elite's Determination, talents that add dice to it or cost Wrath, Ruin, Salvo, Aim, charging, long range, Wrath Criticals, and any ability listed under **What the numbers miss**.

## Requirements

- Foundry VTT V14
- The Wrath & Glory system

This module contains no rules text or stat blocks. It reads the Threats you already own.

## Credits

The list of risks is based on Rob Donoghue's article [Risks](https://walkingmind.evilhat.com/2018/01/17/risks/), in this module's own words.
