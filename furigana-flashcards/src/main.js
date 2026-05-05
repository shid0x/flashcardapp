const { invoke } = window.__TAURI__.core;

let kanjiTextEl;
let definitionEl;
let statusEl;
let flipButtonEl;
let nextButtonEl;
let generateFormEl;
let generateButtonEl;
let sentenceInputEl;

function renderRubySegments(segments) {
  const fragment = document.createDocumentFragment();

  for (const segment of segments) {
    if (segment.reading) {
      const rubyEl = document.createElement("ruby");
      const textEl = document.createElement("span");
      const readingEl = document.createElement("rt");

      textEl.textContent = segment.text;
      readingEl.textContent = segment.reading;
      rubyEl.replaceChildren(textEl, readingEl);
      fragment.append(rubyEl);
    } else {
      fragment.append(document.createTextNode(segment.text));
    }
  }

  kanjiTextEl.replaceChildren(fragment);
}

function setCardView(view, statusText = "") {
  renderRubySegments(view.ruby_segments);
  definitionEl.textContent = view.card.definition;
  definitionEl.hidden = !view.show_definition;
  statusEl.textContent =
    statusText || (view.show_definition ? "Definition shown" : "");
}

function setBusy(isBusy) {
  flipButtonEl.disabled = true;
  nextButtonEl.disabled = true;
  generateButtonEl.disabled = true;

  if (!isBusy) {
    flipButtonEl.disabled = false;
    nextButtonEl.disabled = false;
    generateButtonEl.disabled = false;
  }
}

async function runCommand(commandName, args = {}, statusText = "") {
  setBusy(true);

  try {
    const view = await invoke(commandName, args);
    setCardView(view, statusText);
  } catch (error) {
    statusEl.textContent = String(error);
  } finally {
    setBusy(false);
  }
}

window.addEventListener("DOMContentLoaded", () => {
  kanjiTextEl = document.querySelector("#kanji-text");
  definitionEl = document.querySelector("#definition");
  statusEl = document.querySelector("#status");
  flipButtonEl = document.querySelector("#flip-button");
  nextButtonEl = document.querySelector("#next-button");
  generateFormEl = document.querySelector("#generate-form");
  generateButtonEl = document.querySelector("#generate-button");
  sentenceInputEl = document.querySelector("#sentence-input");

  flipButtonEl.addEventListener("click", () => runCommand("flip_card"));
  nextButtonEl.addEventListener("click", () => runCommand("next_card"));
  generateFormEl.addEventListener("submit", (event) => {
    event.preventDefault();
    runCommand(
      "generate_furigana_preview",
      { sentence: sentenceInputEl.value },
      "Generated preview",
    );
  });

  runCommand("get_current_card");
});
