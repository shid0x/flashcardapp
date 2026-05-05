use serde::Serialize;
use std::sync::Mutex;
use tauri::State;

#[derive(Clone, Serialize)]
struct Flashcard {
    id: u32,
    kanji_text: String,
    reading: String,
    definition: String,
}

#[derive(Serialize)]
struct FlashcardView {
    card: Flashcard,
    show_definition: bool,
}

struct DeckState {
    cards: Vec<Flashcard>,
    current_index: usize,
    show_definition: bool,
}

struct AppState {
    deck: Mutex<DeckState>,
}

fn sample_cards() -> Vec<Flashcard> {
    vec![
        Flashcard {
            id: 1,
            kanji_text: "日本語".into(),
            reading: "にほんご".into(),
            definition: "Japanese language".into(),
        },
        Flashcard {
            id: 2,
            kanji_text: "勉強".into(),
            reading: "べんきょう".into(),
            definition: "Study; diligence".into(),
        },
        Flashcard {
            id: 3,
            kanji_text: "図書館".into(),
            reading: "としょかん".into(),
            definition: "Library".into(),
        },
    ]
}

fn flashcard_view(deck: &DeckState) -> Result<FlashcardView, String> {
    let card = deck
        .cards
        .get(deck.current_index)
        .cloned()
        .ok_or_else(|| "No flashcards are available.".to_string())?;

    Ok(FlashcardView {
        card,
        show_definition: deck.show_definition,
    })
}

// Placeholder for future Lindera integration. For now this keeps the backend
// contract explicit while returning the original sentence as a single token.
fn tokenize_japanese_placeholder(input: &str) -> Vec<String> {
    vec![input.to_string()]
}

#[tauri::command]
fn get_current_card(state: State<'_, AppState>) -> Result<FlashcardView, String> {
    let deck = state
        .deck
        .lock()
        .map_err(|_| "Failed to access flashcard state.".to_string())?;

    flashcard_view(&deck)
}

#[tauri::command]
fn flip_card(state: State<'_, AppState>) -> Result<FlashcardView, String> {
    let mut deck = state
        .deck
        .lock()
        .map_err(|_| "Failed to access flashcard state.".to_string())?;

    deck.show_definition = !deck.show_definition;
    flashcard_view(&deck)
}

#[tauri::command]
fn next_card(state: State<'_, AppState>) -> Result<FlashcardView, String> {
    let mut deck = state
        .deck
        .lock()
        .map_err(|_| "Failed to access flashcard state.".to_string())?;

    if !deck.cards.is_empty() {
        deck.current_index = (deck.current_index + 1) % deck.cards.len();
    }
    deck.show_definition = false;

    flashcard_view(&deck)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .manage(AppState {
            deck: Mutex::new(DeckState {
                cards: sample_cards(),
                current_index: 0,
                show_definition: false,
            }),
        })
        .invoke_handler(tauri::generate_handler![
            get_current_card,
            flip_card,
            next_card
        ])
        .setup(|_| {
            let _ = tokenize_japanese_placeholder("日本語を勉強します。");
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
