use crate::emulator::downloader::get_http_client;
use crate::state::storage::get_data_dir;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;
use std::sync::{Mutex, OnceLock};

const CURRENT_SCHEMA_VERSION: u8 = 2;

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
pub struct GameDetailSection {
    pub title: String,
    pub body: String,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
pub struct GameDetailsPayload {
    pub summary: Option<String>,
    #[serde(default)]
    pub sections: Vec<GameDetailSection>,
    /// 0..=100 score (Metacritic or Steam positive percentage)
    pub rating: Option<u8>,
    /// Localized summary label, e.g. "Muy positivas"
    pub review_summary: Option<String>,
    pub reviews_count: Option<u32>,
    #[serde(default)]
    pub screenshots: Vec<String>,
    /// "steam" | "wikipedia_es" | "wikipedia_en" | "screenscraper" | "none"
    pub source: Option<String>,
    pub user_review: Option<String>,
    pub user_recommended: Option<bool>,
    #[serde(default)]
    pub fetched_at: u64,
    #[serde(default)]
    pub schema_version: u8,
}

static CACHE: OnceLock<Mutex<Option<HashMap<String, GameDetailsPayload>>>> = OnceLock::new();

fn cache_path() -> PathBuf {
    get_data_dir().join("game_details_cache.json")
}

fn with_cache<R>(f: impl FnOnce(&mut HashMap<String, GameDetailsPayload>) -> R) -> R {
    let lock = CACHE.get_or_init(|| Mutex::new(None));
    let mut guard = lock.lock().unwrap_or_else(|e| e.into_inner());
    if guard.is_none() {
        let loaded = fs::read_to_string(cache_path())
            .ok()
            .and_then(|s| serde_json::from_str::<HashMap<String, GameDetailsPayload>>(&s).ok())
            .unwrap_or_default();
        *guard = Some(loaded);
    }
    f(guard.as_mut().unwrap())
}

fn persist_cache(map: &HashMap<String, GameDetailsPayload>) {
    let dir = get_data_dir();
    let _ = fs::create_dir_all(&dir);
    if let Ok(json) = serde_json::to_string_pretty(map) {
        let tmp = dir.join("game_details_cache.json.tmp");
        if fs::write(&tmp, json).is_ok() {
            let _ = fs::rename(&tmp, cache_path());
        }
    }
}

fn now_secs() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

/// Strips ROM region/revision tags like "(USA)", "[!]", "(Rev 1)", etc.
pub fn clean_search_title(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    let mut depth_paren = 0usize;
    let mut depth_brack = 0usize;
    for ch in raw.chars() {
        match ch {
            '(' => depth_paren += 1,
            ')' => depth_paren = depth_paren.saturating_sub(1),
            '[' => depth_brack += 1,
            ']' => depth_brack = depth_brack.saturating_sub(1),
            _ if depth_paren == 0 && depth_brack == 0 => out.push(ch),
            _ => {}
        }
    }
    out.split_whitespace().collect::<Vec<_>>().join(" ")
}

pub fn normalize_cmp(s: &str) -> String {
    s.chars()
        .filter(|c| c.is_alphanumeric())
        .flat_map(|c| c.to_lowercase())
        .collect()
}

/// Strict similarity check so retro exclusives don't accidentally match unrelated Steam indies.
pub fn titles_match_strict(query: &str, candidate: &str) -> bool {
    let q = normalize_cmp(query);
    let c = normalize_cmp(candidate);
    if q.is_empty() || c.is_empty() {
        return false;
    }
    if q == c {
        return true;
    }
    // Allow exact prefix with edition suffix (e.g. "eldenring" vs "eldenringshadowoftheerdtree" only if short delta)
    if c.starts_with(&q) && c.len() <= q.len() + 18 {
        let suffix = &c[q.len()..];
        let allowed_suffixes = [
            "edition",
            "remastered",
            "definitive",
            "goty",
            "complete",
            "hd",
            "deluxe",
            "standard",
            "classic",
            "collection",
            "directors",
            "directorscut",
        ];
        if allowed_suffixes.iter().any(|s| suffix.contains(s)) {
            return true;
        }
    }
    false
}

pub fn translate_steam_review_desc(desc: &str) -> String {
    match desc.trim() {
        "Overwhelmingly Positive" => "Extremadamente positivas".into(),
        "Very Positive" => "Muy positivas".into(),
        "Positive" => "Positivas".into(),
        "Mostly Positive" => "Mayormente positivas".into(),
        "Mixed" => "Variadas".into(),
        "Mostly Negative" => "Mayormente negativas".into(),
        "Negative" => "Negativas".into(),
        "Very Negative" => "Muy negativas".into(),
        "Overwhelmingly Negative" => "Extremadamente negativas".into(),
        other => other.to_string(),
    }
}

fn url_encode(s: &str) -> String {
    let mut out = String::with_capacity(s.len() * 2);
    for b in s.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(b as char);
            }
            b' ' => out.push_str("%20"),
            _ => out.push_str(&format!("%{:02X}", b)),
        }
    }
    out
}

fn trim_at_sentence(text: &str, max_chars: usize) -> String {
    let clean = text.trim();
    if clean.chars().count() <= max_chars {
        return clean.to_string();
    }
    let cut: String = clean.chars().take(max_chars).collect();
    if let Some(dot) = cut.rfind('.') {
        if dot > max_chars / 2 {
            return cut[..=dot].trim().to_string();
        }
    }
    format!("{}...", cut.trim_end())
}

fn strip_html_to_text(html: &str) -> String {
    let normalized = html
        .replace("<br>", "\n")
        .replace("<br/>", "\n")
        .replace("<br />", "\n")
        .replace("</p>", "\n\n")
        .replace("</li>", "\n")
        .replace("</h2>", "\n")
        .replace("</h3>", "\n");
    let mut out = String::with_capacity(normalized.len());
    let mut in_tag = false;
    for ch in normalized.chars() {
        match ch {
            '<' => in_tag = true,
            '>' => in_tag = false,
            _ if !in_tag => out.push(ch),
            _ => {}
        }
    }
    let decoded = out
        .replace("&amp;", "&")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&apos;", "'")
        .replace("&nbsp;", " ")
        .replace("&lt;", "<")
        .replace("&gt;", ">");
    decoded
        .lines()
        .map(|l| l.split_whitespace().collect::<Vec<_>>().join(" "))
        .filter(|l| !l.is_empty())
        .collect::<Vec<_>>()
        .join("\n\n")
}

fn fetch_from_steam(title: &str) -> Option<GameDetailsPayload> {
    let client = get_http_client();
    let search_url = format!(
        "https://store.steampowered.com/api/storesearch/?term={}&l=spanish&cc=US",
        url_encode(title)
    );
    let search_val = client
        .get(&search_url)
        .header("User-Agent", "NewGamePlus/1.0")
        .send()
        .ok()?
        .json::<serde_json::Value>()
        .ok()?;

    let items = search_val.get("items")?.as_array()?;
    let matched = items.iter().find(|it| {
        it.get("name")
            .and_then(|n| n.as_str())
            .is_some_and(|n| titles_match_strict(title, n))
    })?;
    let appid = matched.get("id")?.as_u64()?;

    // 1. App details (Spanish short_description, metacritic, screenshots)
    let details_url = format!(
        "https://store.steampowered.com/api/appdetails?appids={}&l=spanish",
        appid
    );
    let details_val = client
        .get(&details_url)
        .header("User-Agent", "NewGamePlus/1.0")
        .send()
        .ok()?
        .json::<serde_json::Value>()
        .ok()?;
    let entry = details_val.get(appid.to_string())?;
    if !entry.get("success").and_then(|v| v.as_bool()).unwrap_or(false) {
        return None;
    }
    let data = entry.get("data")?;
    let summary = data
        .get("short_description")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    let metacritic = data
        .get("metacritic")
        .and_then(|m| m.get("score"))
        .and_then(|v| v.as_u64())
        .map(|v| v.min(100) as u8);

    let screenshots: Vec<String> = data
        .get("screenshots")
        .and_then(|s| s.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|s| {
                    s.get("path_thumbnail")
                        .or_else(|| s.get("path_full"))
                        .and_then(|u| u.as_str())
                        .map(|u| u.to_string())
                })
                .take(4)
                .collect()
        })
        .unwrap_or_default();

    // 2. Steam user reviews summary
    let reviews_url = format!(
        "https://store.steampowered.com/appreviews/{}?json=1&language=all&num_per_page=0&purchase_type=all",
        appid
    );
    let mut review_summary = None;
    let mut reviews_count = None;
    let mut steam_pct: Option<u8> = None;

    if let Ok(resp) = client
        .get(&reviews_url)
        .header("User-Agent", "NewGamePlus/1.0")
        .send()
    {
        if let Ok(rval) = resp.json::<serde_json::Value>() {
            if let Some(qs) = rval.get("query_summary") {
                let total = qs.get("total_reviews").and_then(|v| v.as_u64()).unwrap_or(0);
                let positive = qs.get("total_positive").and_then(|v| v.as_u64()).unwrap_or(0);
                if total > 0 {
                    reviews_count = Some(total as u32);
                    steam_pct = Some(((positive * 100) / total).min(100) as u8);
                }
                if let Some(desc) = qs.get("review_score_desc").and_then(|v| v.as_str()) {
                    if !desc.is_empty() && desc != "No user reviews" {
                        review_summary = Some(translate_steam_review_desc(desc));
                    }
                }
            }
        }
    }

    summary.as_ref()?;

    let mut sections = Vec::new();
    if let Some(about_html) = data.get("about_the_game").and_then(|v| v.as_str()) {
        let plain = strip_html_to_text(about_html);
        let short_len = summary.as_ref().map(|s| s.len()).unwrap_or(0);
        if plain.len() > short_len + 80 {
            sections.push(GameDetailSection {
                title: "Sobre el juego".into(),
                body: trim_at_sentence(&plain, 900),
            });
        }
    }

    Some(GameDetailsPayload {
        summary,
        sections,
        rating: steam_pct.or(metacritic),
        review_summary,
        reviews_count,
        screenshots,
        source: Some("steam".into()),
        user_review: None,
        user_recommended: None,
        fetched_at: now_secs(),
        schema_version: CURRENT_SCHEMA_VERSION,
    })
}

fn is_non_game_media(page_title: &str, description: &str, extract: &str) -> bool {
    let title_desc = format!("{} {}", page_title, description).to_lowercase();
    let first_sentence = extract
        .split('.')
        .next()
        .unwrap_or(extract)
        .to_lowercase();
    let check = format!("{} {}", title_desc, first_sentence);
    let reject = [
        "serie de televisión",
        "serie de television",
        "serie animada",
        "television series",
        "animated series",
        "película",
        "pelicula",
        "animated film",
        "feature film",
        "banda sonora",
        "soundtrack",
        "álbum de estudio",
        "studio album",
        "historieta",
        "cómic",
        "comic book",
        "manga",
        "novela ligera",
        "light novel",
    ];
    reject.iter().any(|k| check.contains(k))
}

fn is_gaming_wiki_article(page_title: &str, description: &str, extract: &str) -> bool {
    if is_non_game_media(page_title, description, extract) {
        return false;
    }
    let hay = format!("{} {}", description, extract).to_lowercase();
    let keywords = [
        "videojuego",
        "video game",
        "videogame",
        "nintendo",
        "playstation",
        "sega",
        "xbox",
        "arcade",
        "game boy",
        "consola",
        "console",
        "rpg",
        "plataformas",
        "platformer",
        "shooter",
        "desarrollado por",
        "developed by",
        "capcom",
        "konami",
        "square",
        "namco",
        "snk",
        "atari",
    ];
    keywords.iter().any(|k| hay.contains(k))
}

fn map_wiki_section_title(raw: &str) -> Option<&'static str> {
    let lower = raw.trim().to_lowercase();
    if lower.contains("jugabilidad")
        || lower.contains("sistema de juego")
        || lower.contains("modo de juego")
        || lower.contains("mecánica")
        || lower.contains("mecanica")
        || lower == "gameplay"
    {
        return Some("Jugabilidad");
    }
    if lower.contains("argumento")
        || lower.contains("trama")
        || lower.contains("historia")
        || lower.contains("sinopsis")
        || lower == "plot"
        || lower == "story"
        || lower == "synopsis"
    {
        return Some("Argumento");
    }
    if lower.contains("desarrollo") || lower == "development" {
        return Some("Desarrollo");
    }
    if lower.contains("recepción") || lower.contains("recepcion") || lower == "reception" {
        return Some("Recepción");
    }
    None
}

fn parse_wiki_extract(full_text: &str) -> (String, Vec<GameDetailSection>) {
    let mut intro_lines: Vec<String> = Vec::new();
    let mut current_heading: Option<String> = None;
    let mut current_lines: Vec<String> = Vec::new();
    let mut raw_sections: Vec<(String, String)> = Vec::new();

    for line in full_text.lines() {
        let trimmed = line.trim();
        if trimmed.starts_with("==") && trimmed.ends_with("==") && !trimmed.starts_with("===") {
            if let Some(h) = current_heading.take() {
                let body = current_lines.join("\n\n").trim().to_string();
                if !body.is_empty() {
                    raw_sections.push((h, body));
                }
            }
            current_lines.clear();
            let heading = trimmed.trim_matches('=').trim().to_string();
            current_heading = Some(heading);
        } else if trimmed.starts_with("===") && trimmed.ends_with("===") {
            // Skip level-3 subheadings but keep paragraph content underneath
            continue;
        } else if !trimmed.is_empty() {
            if current_heading.is_none() {
                intro_lines.push(trimmed.to_string());
            } else {
                current_lines.push(trimmed.to_string());
            }
        }
    }
    if let Some(h) = current_heading {
        let body = current_lines.join("\n\n").trim().to_string();
        if !body.is_empty() {
            raw_sections.push((h, body));
        }
    }

    let intro = trim_at_sentence(&intro_lines.join("\n\n"), 700);
    let mut sections: Vec<GameDetailSection> = Vec::new();
    let mut seen_titles: Vec<&'static str> = Vec::new();

    for (heading, body) in raw_sections {
        if let Some(mapped) = map_wiki_section_title(&heading) {
            if seen_titles.contains(&mapped) || body.len() < 45 {
                continue;
            }
            seen_titles.push(mapped);
            sections.push(GameDetailSection {
                title: mapped.to_string(),
                body: trim_at_sentence(&body, 580),
            });
            if sections.len() >= 3 {
                break;
            }
        }
    }

    (intro, sections)
}

fn fetch_from_wikipedia(title: &str, lang: &str) -> Option<GameDetailsPayload> {
    let client = get_http_client();
    let suffix = if lang == "es" {
        "videojuego"
    } else {
        "video game"
    };
    let search_url = format!(
        "https://{}.wikipedia.org/w/api.php?action=query&list=search&srsearch={}&srlimit=5&format=json",
        lang,
        url_encode(&format!("{} {}", title, suffix))
    );
    let sval = client
        .get(&search_url)
        .header("User-Agent", "NewGamePlus/1.0 (https://github.com/newgameplus)")
        .send()
        .ok()?
        .json::<serde_json::Value>()
        .ok()?;
    let results = sval
        .get("query")
        .and_then(|q| q.get("search"))
        .and_then(|s| s.as_array())?;

    let q_norm = normalize_cmp(title);

    for item in results {
        let Some(page_title) = item.get("title").and_then(|t| t.as_str()) else {
            continue;
        };
        let clean_page = clean_search_title(page_title);
        let p_norm = normalize_cmp(&clean_page);
        if !(p_norm == q_norm || p_norm.starts_with(&q_norm) || q_norm.starts_with(&p_norm)) {
            continue;
        }

        let extract_url = format!(
            "https://{}.wikipedia.org/w/api.php?action=query&prop=extracts|description&explaintext=1&exsectionformat=wiki&redirects=1&titles={}&format=json",
            lang,
            url_encode(page_title)
        );
        let Ok(resp) = client
            .get(&extract_url)
            .header("User-Agent", "NewGamePlus/1.0 (https://github.com/newgameplus)")
            .send()
        else {
            continue;
        };
        if !resp.status().is_success() {
            continue;
        }
        let Ok(val) = resp.json::<serde_json::Value>() else {
            continue;
        };
        let Some(pages) = val
            .get("query")
            .and_then(|q| q.get("pages"))
            .and_then(|p| p.as_object())
        else {
            continue;
        };
        let Some(page) = pages.values().next() else {
            continue;
        };
        let full_extract = page
            .get("extract")
            .and_then(|e| e.as_str())
            .unwrap_or("")
            .trim();
        let desc = page
            .get("description")
            .and_then(|d| d.as_str())
            .unwrap_or("");

        if full_extract.len() < 40 || !is_gaming_wiki_article(page_title, desc, full_extract) {
            continue;
        }

        let (intro, sections) = parse_wiki_extract(full_extract);
        if intro.len() < 40 {
            continue;
        }

        return Some(GameDetailsPayload {
            summary: Some(intro),
            sections,
            rating: None,
            review_summary: None,
            reviews_count: None,
            screenshots: Vec::new(),
            source: Some(format!("wikipedia_{}", lang)),
            user_review: None,
            user_recommended: None,
            fetched_at: now_secs(),
            schema_version: CURRENT_SCHEMA_VERSION,
        });
    }
    None
}

fn fetch_from_screenscraper(title: &str, platform: &str) -> Option<GameDetailsPayload> {
    let (dev_id, dev_pass, user, pass) =
        crate::commands::screenscraper::get_active_credentials().ok()?;
    let client = get_http_client();

    let mut url = format!(
        "https://api.screenscraper.fr/api2/jeuRecherche.php?devid={}&devpassword={}&softname=NewGamePlus&output=json&recherche={}",
        url_encode(&dev_id),
        url_encode(&dev_pass),
        url_encode(title)
    );
    if let (Some(u), Some(p)) = (user.as_deref(), pass.as_deref()) {
        url.push_str(&format!("&ssid={}&sspassword={}", url_encode(u), url_encode(p)));
    }
    if let Some(sys_id) = crate::metadata::screenscraper::platform_to_screenscraper_id(platform) {
        url.push_str(&format!("&systemeid={}", sys_id));
    }

    let val = client
        .get(&url)
        .header("User-Agent", "NewGamePlus/1.0")
        .send()
        .ok()?
        .json::<serde_json::Value>()
        .ok()?;

    let jeux = val
        .get("response")
        .and_then(|r| r.get("jeux"))
        .and_then(|j| j.as_array())?;

    for jeu in jeux.iter().take(4) {
        let Some(synopses) = jeu.get("synopsis").and_then(|s| s.as_array()) else {
            continue;
        };
        let pick = |lang: &str| {
            synopses
                .iter()
                .find(|s| s.get("langue").and_then(|l| l.as_str()) == Some(lang))
                .and_then(|s| s.get("text").and_then(|t| t.as_str()))
                .map(|t| t.trim().to_string())
                .filter(|t| t.len() >= 30)
        };
        if let Some(text) = pick("es").or_else(|| pick("en")) {
            return Some(GameDetailsPayload {
                summary: Some(trim_at_sentence(&text, 850)),
                sections: Vec::new(),
                rating: None,
                review_summary: None,
                reviews_count: None,
                screenshots: Vec::new(),
                source: Some("screenscraper".into()),
                user_review: None,
                user_recommended: None,
                fetched_at: now_secs(),
                schema_version: CURRENT_SCHEMA_VERSION,
            });
        }
    }
    None
}

/// Returns cached game details, or fetches them on-demand via Steam Store API / Wikipedia ES / EN / ScreenScraper.
pub fn get_or_fetch_game_details(
    game_id: &str,
    raw_title: &str,
    platform: &str,
    force: bool,
) -> GameDetailsPayload {
    let existing = with_cache(|map| map.get(game_id).cloned());
    if !force {
        if let Some(cached) = existing.as_ref() {
            let bad_wiki_cache = cached
                .summary
                .as_deref()
                .map(|s| is_non_game_media("", "", s))
                .unwrap_or(false);
            if cached.fetched_at > 0
                && cached.schema_version >= CURRENT_SCHEMA_VERSION
                && !bad_wiki_cache
            {
                return cached.clone();
            }
        }
    }

    let clean = clean_search_title(raw_title);
    let prefer_steam_first = matches!(
        platform.to_uppercase().as_str(),
        "PC" | "WINDOWS" | "STEAM" | "SWITCH" | "PS3" | "PS4" | "XBOX" | "XBOX360"
    );

    let mut fetched = if prefer_steam_first {
        fetch_from_steam(&clean)
            .or_else(|| fetch_from_wikipedia(&clean, "es"))
            .or_else(|| fetch_from_wikipedia(&clean, "en"))
            .or_else(|| fetch_from_screenscraper(&clean, platform))
    } else {
        fetch_from_wikipedia(&clean, "es")
            .or_else(|| fetch_from_wikipedia(&clean, "en"))
            .or_else(|| fetch_from_screenscraper(&clean, platform))
            .or_else(|| fetch_from_steam(&clean))
    }
    .unwrap_or_else(|| GameDetailsPayload {
        source: Some("none".into()),
        fetched_at: now_secs(),
        schema_version: CURRENT_SCHEMA_VERSION,
        ..Default::default()
    });

    // Preserve any saved user review
    if let Some(prev) = existing {
        fetched.user_review = prev.user_review;
        fetched.user_recommended = prev.user_recommended;
    }

    with_cache(|map| {
        map.insert(game_id.to_string(), fetched.clone());
        persist_cache(map);
    });

    fetched
}

pub fn save_user_review(game_id: &str, review: String, recommended: bool) -> GameDetailsPayload {
    with_cache(|map| {
        let entry = map.entry(game_id.to_string()).or_default();
        let trimmed = review.trim().to_string();
        entry.user_review = if trimmed.is_empty() {
            None
        } else {
            Some(trimmed)
        };
        entry.user_recommended = Some(recommended);
        let out = entry.clone();
        persist_cache(map);
        out
    })
}

#[cfg(test)]
mod game_info_tests {
    use super::*;

    #[test]
    fn cleans_rom_tags_properly() {
        assert_eq!(
            clean_search_title("Super Mario World (USA) [!]"),
            "Super Mario World"
        );
        assert_eq!(
            clean_search_title("Donkey Kong Country (Europe) (En,Fr,De) (Rev 1)"),
            "Donkey Kong Country"
        );
    }

    #[test]
    fn matches_steam_titles_strictly() {
        assert!(titles_match_strict("Elden Ring", "ELDEN RING"));
        assert!(titles_match_strict(
            "Dishonored",
            "Dishonored: Definitive Edition"
        ));
        assert!(!titles_match_strict("Super Mario World", "Super Mario Bros."));
        assert!(!titles_match_strict("Donkey Kong Country", "Donkey Kong 64"));
    }

    #[test]
    fn translates_steam_review_labels() {
        assert_eq!(
            translate_steam_review_desc("Overwhelmingly Positive"),
            "Extremadamente positivas"
        );
        assert_eq!(translate_steam_review_desc("Very Positive"), "Muy positivas");
        assert_eq!(translate_steam_review_desc("Mixed"), "Variadas");
    }
}
