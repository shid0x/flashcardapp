const { invoke } = window.__TAURI__.core;

let kanjiTextEl;
let definitionEl;
let statusEl;
let flipButtonEl;
let nextButtonEl;

function setCardView(view) {
  const kanjiSpan = document.createElement("span");
  const readingEl = document.createElement("rt");

  kanjiSpan.textContent = view.card.kanji_text;
  readingEl.textContent = view.card.reading;

  kanjiTextEl.replaceChildren(kanjiSpan, readingEl);
  definitionEl.textContent = view.card.definition;
  definitionEl.hidden = !view.show_definition;
  statusEl.textContent = view.show_definition ? "Definition shown" : "";
}

async function runCommand(commandName) {
  flipButtonEl.disabled = true;
  nextButtonEl.disabled = true;

  try {
    const view = await invoke(commandName);
    setCardView(view);
  } catch (error) {
    statusEl.textContent = String(error);
  } finally {
    flipButtonEl.disabled = false;
    nextButtonEl.disabled = false;
  }
}

window.addEventListener("DOMContentLoaded", () => {
  kanjiTextEl = document.querySelector("#kanji-text");
  definitionEl = document.querySelector("#definition");
  statusEl = document.querySelector("#status");
  flipButtonEl = document.querySelector("#flip-button");
  nextButtonEl = document.querySelector("#next-button");

  flipButtonEl.addEventListener("click", () => runCommand("flip_card"));
  nextButtonEl.addEventListener("click", () => runCommand("next_card"));

  runCommand("get_current_card");
});
