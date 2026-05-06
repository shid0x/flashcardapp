const { invoke } = window.__TAURI__.core;
const Database = window.__TAURI__.sql;

const DB_URL = "sqlite:flashcards.db";
const SAVE_DELAY_MS = 500;

let db;
let decks = [];
let cards = [];
let selectedDeckId = null;
let currentCardIndex = 0;
let showDefinition = false;
let reviewActive = false;
let pendingFocusCardId = null;
let saveTimers = new Map();

let deckListEl;
let welcomePanelEl;
let studyPanelEl;
let editorPanelEl;
let selectedDeckTitleEl;
let kanjiTextEl;
let definitionEl;
let statusEl;
let flipButtonEl;
let nextButtonEl;
let backToCardsButtonEl;
let startReviewButtonEl;
let createDeckButtonEl;
let addCardButtonEl;
let cardTableBodyEl;
let emptyStateEl;

function now() {
  return new Date().toISOString();
}

function setStatus(message) {
  statusEl.textContent = message;
}

function setBusy(isBusy) {
  createDeckButtonEl.disabled = isBusy;
  addCardButtonEl.disabled = isBusy || selectedDeckId === null;
  startReviewButtonEl.disabled = isBusy || selectedDeckId === null || cards.length === 0;
  flipButtonEl.disabled = isBusy || !reviewActive || cards.length === 0;
  nextButtonEl.disabled = isBusy || !reviewActive || cards.length === 0;
  backToCardsButtonEl.disabled = isBusy || !reviewActive;
}

async function generateSegments(sentence) {
  if (!sentence.trim()) {
    return [];
  }

  return await invoke("generate_ruby_segments_for_sentence", { sentence });
}

function readingFromSegments(segments) {
  return segments
    .map((segment) => segment.reading || segment.text)
    .join("");
}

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

async function openDatabase() {
  db = await Database.load(DB_URL);
  await db.execute("PRAGMA foreign_keys = ON");
}

async function seedDefaultDeckIfEmpty() {
  const rows = await db.select("SELECT COUNT(*) AS deck_count FROM decks");
  const deckCount = Number(rows[0]?.deck_count || 0);

  if (deckCount > 0) {
    return;
  }

  const timestamp = now();
  await db.execute(
    "INSERT INTO decks (name, created_at, updated_at) VALUES (?, ?, ?)",
    ["Starter Japanese", timestamp, timestamp],
  );
  const deckRows = await db.select("SELECT id FROM decks ORDER BY id DESC LIMIT 1");
  const deckId = deckRows[0].id;
  const starterCards = [
    ["日本語", "Japanese language"],
    ["勉強", "Study; diligence"],
    ["図書館", "Library"],
  ];

  for (const [kanjiText, definition] of starterCards) {
    const segments = await generateSegments(kanjiText);
    await db.execute(
      `INSERT INTO cards
        (deck_id, kanji_text, reading, definition, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        deckId,
        kanjiText,
        readingFromSegments(segments),
        definition,
        timestamp,
        timestamp,
      ],
    );
  }
}

async function loadDecks() {
  decks = await db.select(
    "SELECT id, name, created_at, updated_at FROM decks ORDER BY updated_at DESC, id DESC",
  );

  if (selectedDeckId && !decks.some((deck) => deck.id === selectedDeckId)) {
    selectedDeckId = null;
  }

  renderDecks();
}

async function loadCardsForSelectedDeck() {
  if (selectedDeckId === null) {
    cards = [];
    renderCards();
    renderWorkspace();
    return;
  }

  cards = await db.select(
    `SELECT id, deck_id, kanji_text, reading, definition, created_at, updated_at
     FROM cards
     WHERE deck_id = ?
     ORDER BY id ASC`,
    [selectedDeckId],
  );
  currentCardIndex = Math.min(currentCardIndex, Math.max(cards.length - 1, 0));
  showDefinition = false;
  reviewActive = false;
  renderCards();
  renderWorkspace();
}

function selectedDeck() {
  return decks.find((deck) => deck.id === selectedDeckId) || null;
}

function renderDecks() {
  deckListEl.replaceChildren();

  if (decks.length === 0) {
    const empty = document.createElement("p");
    empty.className = "sidebar-empty";
    empty.textContent = "Create your first deck.";
    deckListEl.append(empty);
    return;
  }

  for (const deck of decks) {
    const row = document.createElement("div");
    const selectButton = document.createElement("button");
    const renameButton = document.createElement("button");
    const deleteButton = document.createElement("button");

    row.className = "deck-row";
    row.dataset.active = String(deck.id === selectedDeckId);
    selectButton.className = "deck-select";
    selectButton.type = "button";
    selectButton.textContent = deck.name;
    selectButton.addEventListener("click", () => selectDeck(deck.id));

    renameButton.className = "small-button";
    renameButton.type = "button";
    renameButton.textContent = "Edit";
    renameButton.addEventListener("click", () => renameDeck(deck));

    deleteButton.className = "small-button danger";
    deleteButton.type = "button";
    deleteButton.textContent = "Delete";
    deleteButton.addEventListener("click", () => deleteDeck(deck));

    row.append(selectButton, renameButton, deleteButton);
    deckListEl.append(row);
  }
}

function renderCards() {
  cardTableBodyEl.replaceChildren();
  addCardButtonEl.disabled = selectedDeckId === null;
  startReviewButtonEl.disabled = selectedDeckId === null || cards.length === 0;

  if (selectedDeckId === null) {
    emptyStateEl.textContent = "Create a deck to start adding cards.";
    return;
  }

  if (cards.length === 0) {
    emptyStateEl.textContent = "This deck is empty. Add a card to begin.";
    return;
  }

  emptyStateEl.textContent = "";

  for (const card of cards) {
    const row = document.createElement("tr");
    const japaneseCell = editableCell(card.kanji_text, "Japanese text", "kanji_text");
    const readingCell = document.createElement("td");
    const definitionCell = editableCell(card.definition, "Definition", "definition");
    const actionsCell = document.createElement("td");
    const deleteButton = document.createElement("button");

    row.dataset.cardId = String(card.id);
    japaneseCell.addEventListener("input", () =>
      handleEditableInput(japaneseCell, card.id, "kanji_text"),
    );
    definitionCell.addEventListener("input", () =>
      handleEditableInput(definitionCell, card.id, "definition"),
    );

    readingCell.className = "reading-cell";
    readingCell.textContent = card.reading;

    actionsCell.className = "row-actions";
    deleteButton.className = "small-button danger";
    deleteButton.type = "button";
    deleteButton.textContent = "Delete";
    deleteButton.addEventListener("click", () => deleteCard(card));
    actionsCell.append(deleteButton);

    row.append(japaneseCell, readingCell, definitionCell, actionsCell);
    cardTableBodyEl.append(row);
  }

  focusPendingCard();
}

function editableCell(value, label, field) {
  const cell = document.createElement("td");
  cell.contentEditable = "true";
  cell.spellcheck = false;
  cell.dataset.placeholder = label;
  cell.dataset.field = field;
  cell.textContent = value;
  updateEditableEmptyState(cell);
  return cell;
}

function handleEditableInput(cell, cardId, field) {
  updateEditableEmptyState(cell);
  scheduleCardSave(cardId, field, cell.textContent);
}

function updateEditableEmptyState(cell) {
  cell.dataset.empty = String(cell.textContent.trim().length === 0);
}

function focusPendingCard() {
  if (pendingFocusCardId === null) {
    return;
  }

  const cell = cardTableBodyEl.querySelector(
    `tr[data-card-id="${pendingFocusCardId}"] td[data-field="kanji_text"]`,
  );

  if (cell) {
    cell.focus();
    const selection = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(cell);
    range.collapse(false);
    selection.removeAllRanges();
    selection.addRange(range);
  }

  pendingFocusCardId = null;
}

async function renderStudyCard() {
  const deck = selectedDeck();
  selectedDeckTitleEl.textContent = deck ? deck.name : "No deck selected";
  flipButtonEl.disabled = !reviewActive || cards.length === 0;
  nextButtonEl.disabled = !reviewActive || cards.length === 0;

  if (!deck) {
    kanjiTextEl.textContent = "Create a deck to begin";
    definitionEl.hidden = true;
    return;
  }

  if (cards.length === 0) {
    kanjiTextEl.textContent = "No cards yet";
    definitionEl.hidden = true;
    return;
  }

  const card = cards[currentCardIndex];
  const segments = await generateSegments(card.kanji_text);
  if (segments.length > 0) {
    renderRubySegments(segments);
  } else {
    kanjiTextEl.textContent = "Untitled card";
  }
  definitionEl.textContent = card.definition || "No definition yet";
  definitionEl.hidden = !showDefinition;
}

function renderWorkspace() {
  const hasDeck = selectedDeckId !== null;

  welcomePanelEl.hidden = true;
  editorPanelEl.hidden = !hasDeck || reviewActive;
  studyPanelEl.hidden = !reviewActive;

  if (!hasDeck) {
    selectedDeckTitleEl.textContent = "No deck selected";
    kanjiTextEl.textContent = "Select a deck to start reviewing";
    definitionEl.hidden = true;
  }
}

function stopReview() {
  reviewActive = false;
  showDefinition = false;
  renderWorkspace();
  renderCards();
  setStatus("Back to card editing.");
}

async function selectDeck(deckId) {
  selectedDeckId = deckId;
  currentCardIndex = 0;
  showDefinition = false;
  reviewActive = false;
  renderDecks();
  await loadCardsForSelectedDeck();
}

async function startReview() {
  if (selectedDeckId === null || cards.length === 0) {
    setStatus("Add a card before starting review.");
    return;
  }

  currentCardIndex = 0;
  showDefinition = false;
  reviewActive = true;
  renderWorkspace();
  await renderStudyCard();
  setStatus("Review started.");
}

async function createDeck() {
  const name = prompt("Deck name", "New Deck")?.trim();

  if (!name) {
    return;
  }

  const timestamp = now();
  await db.execute(
    "INSERT INTO decks (name, created_at, updated_at) VALUES (?, ?, ?)",
    [name, timestamp, timestamp],
  );
  const rows = await db.select("SELECT id FROM decks ORDER BY id DESC LIMIT 1");
  selectedDeckId = rows[0].id;
  currentCardIndex = 0;
  reviewActive = false;
  await loadDecks();
  await loadCardsForSelectedDeck();
  setStatus("Deck created.");
}

async function renameDeck(deck) {
  const name = prompt("Rename deck", deck.name)?.trim();

  if (!name || name === deck.name) {
    return;
  }

  await db.execute("UPDATE decks SET name = ?, updated_at = ? WHERE id = ?", [
    name,
    now(),
    deck.id,
  ]);
  await loadDecks();
  setStatus("Deck renamed.");
}

async function deleteDeck(deck) {
  const confirmed = confirm(`Delete "${deck.name}" and all its cards?`);

  if (!confirmed) {
    return;
  }

  await db.execute("DELETE FROM cards WHERE deck_id = ?", [deck.id]);
  await db.execute("DELETE FROM decks WHERE id = ?", [deck.id]);
  if (selectedDeckId === deck.id) {
    selectedDeckId = null;
    currentCardIndex = 0;
    reviewActive = false;
  }
  await loadDecks();
  await loadCardsForSelectedDeck();
  setStatus("Deck deleted.");
}

async function addCard() {
  if (selectedDeckId === null) {
    return;
  }

  const timestamp = now();
  await db.execute(
    `INSERT INTO cards
      (deck_id, kanji_text, reading, definition, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [selectedDeckId, "", "", "", timestamp, timestamp],
  );
  const rows = await db.select("SELECT id FROM cards ORDER BY id DESC LIMIT 1");
  pendingFocusCardId = rows[0].id;
  await db.execute("UPDATE decks SET updated_at = ? WHERE id = ?", [
    timestamp,
    selectedDeckId,
  ]);
  await loadCardsForSelectedDeck();
  currentCardIndex = cards.length - 1;
  if (reviewActive) {
    await renderStudyCard();
  }
  setStatus("Card added.");
}

async function deleteCard(card) {
  const confirmed = confirm(`Delete "${card.kanji_text}"?`);

  if (!confirmed) {
    return;
  }

  await db.execute("DELETE FROM cards WHERE id = ?", [card.id]);
  await db.execute("UPDATE decks SET updated_at = ? WHERE id = ?", [
    now(),
    selectedDeckId,
  ]);
  await loadCardsForSelectedDeck();
  setStatus("Card deleted.");
}

function scheduleCardSave(cardId, field, value) {
  const key = `${cardId}:${field}`;
  clearTimeout(saveTimers.get(key));
  saveTimers.set(
    key,
    setTimeout(() => saveCardEdit(cardId, field, value), SAVE_DELAY_MS),
  );
}

async function saveCardEdit(cardId, field, value) {
  const card = cards.find((item) => item.id === cardId);

  if (!card) {
    return;
  }

  try {
    const trimmedValue = value.trim();
    const timestamp = now();

    if (field === "definition") {
      await db.execute(
        "UPDATE cards SET definition = ?, updated_at = ? WHERE id = ?",
        [trimmedValue, timestamp, cardId],
      );
      card.definition = trimmedValue;
    }

    if (field === "kanji_text") {
      const segments = trimmedValue ? await generateSegments(trimmedValue) : [];
      const reading = readingFromSegments(segments);

      await db.execute(
        "UPDATE cards SET kanji_text = ?, reading = ?, updated_at = ? WHERE id = ?",
        [trimmedValue, reading, timestamp, cardId],
      );
      card.kanji_text = trimmedValue;
      card.reading = reading;
      renderCards();
    }

    await db.execute("UPDATE decks SET updated_at = ? WHERE id = ?", [
      timestamp,
      selectedDeckId,
    ]);
    if (reviewActive) {
      await renderStudyCard();
    }
    setStatus("Saved.");
  } catch (error) {
    setStatus(String(error));
  }
}

async function initialize() {
  deckListEl = document.querySelector("#deck-list");
  welcomePanelEl = document.querySelector("#welcome-panel");
  studyPanelEl = document.querySelector("#study-panel");
  editorPanelEl = document.querySelector("#editor-panel");
  selectedDeckTitleEl = document.querySelector("#selected-deck-title");
  kanjiTextEl = document.querySelector("#kanji-text");
  definitionEl = document.querySelector("#definition");
  statusEl = document.querySelector("#status");
  flipButtonEl = document.querySelector("#flip-button");
  nextButtonEl = document.querySelector("#next-button");
  backToCardsButtonEl = document.querySelector("#back-to-cards-button");
  startReviewButtonEl = document.querySelector("#start-review-button");
  createDeckButtonEl = document.querySelector("#create-deck-button");
  addCardButtonEl = document.querySelector("#add-card-button");
  cardTableBodyEl = document.querySelector("#card-table-body");
  emptyStateEl = document.querySelector("#empty-state");

  createDeckButtonEl.addEventListener("click", () => createDeck());
  addCardButtonEl.addEventListener("click", () => addCard());
  startReviewButtonEl.addEventListener("click", () => startReview());
  backToCardsButtonEl.addEventListener("click", () => stopReview());
  flipButtonEl.addEventListener("click", async () => {
    showDefinition = !showDefinition;
    await renderStudyCard();
  });
  nextButtonEl.addEventListener("click", async () => {
    if (cards.length === 0) {
      return;
    }
    currentCardIndex = (currentCardIndex + 1) % cards.length;
    showDefinition = false;
    await renderStudyCard();
  });

  try {
    setBusy(true);
    await openDatabase();
    await seedDefaultDeckIfEmpty();
    await loadDecks();
    renderWorkspace();
    setStatus("Select a deck.");
  } catch (error) {
    setStatus(String(error));
  } finally {
    setBusy(false);
  }
}

window.addEventListener("DOMContentLoaded", initialize);
