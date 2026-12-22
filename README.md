# W&G Encounter Builder

A Foundry VTT module for *Wrath & Glory*. It compares your Agents with every Threat in your compendiums and shows how dangerous each one is.

It is a guide to danger, not a prediction of who wins.

## Use

1. Open the **Actors** tab and press **Encounter Builder**.
2. Tick the Agents taking part. Party strength comes from the XP they have spent, and you can override it.
3. Filter by role or keyword, and tick the **Sources** you want to include.
4. Type a **Mob** size into any Troop's row to see what that many of them can do.
5. Press **Details** on any Threat to see the dice, damage and odds behind its rating.
6. Drag a Threat onto the map to use it.

## Ratings

| Rating | Meaning |
|---|---|
| On target | An Adversary has at least a 35% chance to cause 2+ Wounds per attack. An Elite has at least a 25% chance to cause 1+ Wound. |
| Extreme | Two hits have at least a 50% chance of taking the Agent down. |
| Chaff, Nuisance, Threat, Serious | Troops, by their chance to cause 1+ Wound: under 10%, 10%, 25% and 50%. |

You can change these numbers at the top of `scripts/maths.js`.

## Not counted

Determination, special abilities, psychic powers, Ruin, Salvo, Aim, charging and long range.

## Requirements

- Foundry VTT V14
- The Wrath & Glory system

This module contains no rules text or stat blocks. It reads the Threats you already own.
