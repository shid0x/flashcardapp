use lindera::dictionary::load_dictionary;
use lindera::mode::Mode;
use lindera::segmenter::Segmenter;
use lindera::tokenizer::Tokenizer;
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
    ruby_segments: Vec<RubySegment>,
    show_definition: bool,
}

#[derive(Clone, Serialize)]
struct RubySegment {
    text: String,
    reading: Option<String>,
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
            reading: String::new(),
            definition: "Japanese language".into(),
        },
        Flashcard {
            id: 2,
            kanji_text: "勉強".into(),
            reading: String::new(),
            definition: "Study; diligence".into(),
        },
        Flashcard {
            id: 3,
            kanji_text: "図書館".into(),
            reading: String::new(),
            definition: "Library".into(),
        },
    ]
}

fn flashcard_view(deck: &DeckState) -> Result<FlashcardView, String> {
    let mut card = deck
        .cards
        .get(deck.current_index)
        .cloned()
        .ok_or_else(|| "No flashcards are available.".to_string())?;
    let ruby_segments = generate_ruby_segments(&card.kanji_text)?;
    card.reading = reading_from_segments(&ruby_segments);

    Ok(FlashcardView {
        card,
        ruby_segments,
        show_definition: deck.show_definition,
    })
}

fn generate_ruby_segments(input: &str) -> Result<Vec<RubySegment>, String> {
    let sentence = input.trim();

    if sentence.is_empty() {
        return Err("Enter a Japanese sentence first.".to_string());
    }

    let dictionary = load_dictionary("embedded://ipadic")
        .map_err(|err| format!("Lindera setup failed: {err}"))?;
    let segmenter = Segmenter::new(Mode::Normal, dictionary, None);
    let tokenizer = Tokenizer::new(segmenter);
    let mut tokens = tokenizer
        .tokenize(sentence)
        .map_err(|err| format!("Japanese tokenization failed: {err}"))?;

    let mut segments = Vec::new();

    for token in tokens.iter_mut() {
        let text = token.surface.to_string();
        let reading = token
            .details()
            .get(7)
            .filter(|reading| **reading != "*")
            .map(|reading| katakana_to_hiragana(reading))
            .filter(|reading| should_show_reading(&text, reading));

        segments.push(RubySegment { text, reading });
    }

    Ok(segments)
}

fn reading_from_segments(segments: &[RubySegment]) -> String {
    segments
        .iter()
        .map(|segment| {
            segment
                .reading
                .clone()
                .unwrap_or_else(|| segment.text.clone())
        })
        .collect::<Vec<_>>()
        .join("")
}

fn should_show_reading(text: &str, reading: &str) -> bool {
    !reading.is_empty() && contains_kanji(text) && text != reading
}

fn contains_kanji(text: &str) -> bool {
    text.chars().any(|character| {
        matches!(
            character,
            '\u{3400}'..='\u{4dbf}' | '\u{4e00}'..='\u{9fff}' | '\u{f900}'..='\u{faff}'
        )
    })
}

fn katakana_to_hiragana(input: &str) -> String {
    input
        .chars()
        .map(|character| match character {
            '\u{30a1}'..='\u{30f6}' => char::from_u32(character as u32 - 0x60).unwrap_or(character),
            _ => character,
        })
        .collect()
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

#[tauri::command]
fn generate_furigana_preview(sentence: &str) -> Result<FlashcardView, String> {
    let ruby_segments = generate_ruby_segments(sentence)?;
    let reading = reading_from_segments(&ruby_segments);
    let trimmed_sentence = sentence.trim().to_string();

    Ok(FlashcardView {
        card: Flashcard {
            id: 0,
            kanji_text: trimmed_sentence,
            reading,
            definition: "Generated furigana preview".into(),
        },
        ruby_segments,
        show_definition: false,
    })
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
            next_card,
            generate_furigana_preview
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
