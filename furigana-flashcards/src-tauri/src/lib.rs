use lindera::dictionary::load_dictionary;
use lindera::mode::Mode;
use lindera::segmenter::Segmenter;
use lindera::tokenizer::Tokenizer;
use serde::Serialize;
use tauri_plugin_sql::{Migration, MigrationKind};

const DATABASE_URL: &str = "sqlite:flashcards.db";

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
fn generate_ruby_segments_for_sentence(sentence: &str) -> Result<Vec<RubySegment>, String> {
    generate_ruby_segments(sentence)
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

fn migrations() -> Vec<Migration> {
    vec![Migration {
        version: 1,
        description: "create_decks_and_cards",
        sql: r#"
            CREATE TABLE IF NOT EXISTS decks (
                id INTEGER PRIMARY KEY,
                name TEXT NOT NULL,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS cards (
                id INTEGER PRIMARY KEY,
                deck_id INTEGER NOT NULL,
                kanji_text TEXT NOT NULL,
                reading TEXT NOT NULL DEFAULT '',
                definition TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                FOREIGN KEY(deck_id) REFERENCES decks(id) ON DELETE CASCADE
            );

            CREATE INDEX IF NOT EXISTS idx_cards_deck_id ON cards(deck_id);
        "#,
        kind: MigrationKind::Up,
    }]
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(
            tauri_plugin_sql::Builder::default()
                .add_migrations(DATABASE_URL, migrations())
                .build(),
        )
        .invoke_handler(tauri::generate_handler![
            generate_ruby_segments_for_sentence,
            generate_furigana_preview
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
