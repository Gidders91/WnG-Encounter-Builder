import { ID, openBuilder } from "./window.js";

Hooks.once("init", () => {
  game.settings.register(ID, "filters", { scope: "client", config: false, type: Object, default: {} });
  game.settings.register(ID, "encounters", { scope: "user", config: false, type: Object, default: {} }); // follows the GM between computers
});

Hooks.once("ready", () => {
  if (game.user.isGM) game.modules.get(ID).api = { open: openBuilder };
});

// Add the button to the top of the Actors tab
Hooks.on("renderActorDirectory", (app, html) => {
  if (!game.user.isGM || html.querySelector(".tg-open-builder")) return;
  const button = document.createElement("button");
  button.type = "button";
  button.className = "tg-open-builder";
  button.innerHTML = '<i class="fa-solid fa-skull"></i> Encounter Builder';
  button.addEventListener("click", openBuilder);
  (html.querySelector(".directory-header .header-actions") ?? html).append(button);
});
