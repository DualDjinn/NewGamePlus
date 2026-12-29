use crate::emulator::downloader::get_http_client;
use crate::state::storage::get_data_dir;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;
use std::sync::{Mutex, OnceLock};

const CURRENT_SCHEMA_VERSION: u8 = 3;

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
    #[serde(default)]
    pub players: Option<String>,
    #[serde(default)]
    pub language: Option<String>,
}

pub fn normalize_details_lang(raw: Option<&str>) -> &'static str {
    match raw.map(|s| s.trim().to_lowercase()) {
        Some(ref s) if s.starts_with("en") => "en",
        _ => "es",
    }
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

/// Derives a normalized players string ("1", "Co-op", "Multijugador") from Steam `categories`.
pub fn parse_steam_players(categories: Option<&[serde_json::Value]>) -> Option<String> {
    let arr = categories?;
    let mut has_single = false;
    let mut has_coop = false;
    let mut has_multi = false;
    for cat in arr {
        let id = cat.get("id").and_then(|v| v.as_u64()).unwrap_or(0);
        match id {
            2 => has_single = true,
            9 | 38 | 39 => has_coop = true,
            1 | 24 | 36 | 37 | 49 => has_multi = true,
            _ => {}
        }
    }
    if has_multi && has_coop {
        Some("Multijugador / Co-op".into())
    } else if has_multi {
        Some("Multijugador".into())
    } else if has_coop {
        Some("Co-op".into())
    } else if has_single {
        Some("1".into())
    } else {
        None
    }
}

fn fetch_from_steam(title: &str, lang: &str) -> Option<GameDetailsPayload> {
    let client = get_http_client();
    let steam_lang = if lang == "en" { "english" } else { "spanish" };
    let search_url = format!(
        "https://store.steampowered.com/api/storesearch/?term={}&l={}&cc=US",
        url_encode(title),
        steam_lang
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

    // 1. App details (localized short_description, metacritic, screenshots)
    let details_url = format!(
        "https://store.steampowered.com/api/appdetails?appids={}&l={}",
        appid, steam_lang
    );
    let details_val = client
        .get(&details_url)
        .header("User-Agent", "NewGamePlus/1.0")
        .send()
        .ok()?
        .json::<serde_json::Value>()
        .ok()?;
    let entry = details_val.get(appid.to_string())?;
    if !entry
        .get("success")
        .and_then(|v| v.as_bool())
        .unwrap_or(false)
    {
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
                let total = qs
                    .get("total_reviews")
                    .and_then(|v| v.as_u64())
                    .unwrap_or(0);
                let positive = qs
                    .get("total_positive")
                    .and_then(|v| v.as_u64())
                    .unwrap_or(0);
                if total > 0 {
                    reviews_count = Some(total as u32);
                    steam_pct = Some(((positive * 100) / total).min(100) as u8);
                }
                if let Some(desc) = qs.get("review_score_desc").and_then(|v| v.as_str()) {
                    if !desc.is_empty() && desc != "No user reviews" {
                        review_summary = Some(if lang == "en" {
                            desc.trim().to_string()
                        } else {
                            translate_steam_review_desc(desc)
                        });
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
                title: if lang == "en" {
                    "About the game".into()
                } else {
                    "Sobre el juego".into()
                },
                body: trim_at_sentence(&plain, 900),
            });
        }
    }

    let players = parse_steam_players(
        data.get("categories")
            .and_then(|c| c.as_array())
            .map(|v| v.as_slice()),
    );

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
        players,
        language: Some(lang.to_string()),
    })
}

fn is_non_game_media(page_title: &str, description: &str, extract: &str) -> bool {
    let title_desc = format!("{} {}", page_title, description).to_lowercase();
    let first_sentence = extract.split('.').next().unwrap_or(extract).to_lowercase();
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

fn map_wiki_section_title(raw: &str, ui_lang: &str) -> Option<&'static str> {
    let lower = raw.trim().to_lowercase();
    let is_en = ui_lang == "en";
    if lower.contains("jugabilidad")
        || lower.contains("sistema de juego")
        || lower.contains("modo de juego")
        || lower.contains("mecánica")
        || lower.contains("mecanica")
        || lower == "gameplay"
    {
        return Some(if is_en { "Gameplay" } else { "Jugabilidad" });
    }
    if lower.contains("argumento")
        || lower.contains("trama")
        || lower.contains("historia")
        || lower.contains("sinopsis")
        || lower == "plot"
        || lower == "story"
        || lower == "synopsis"
    {
        return Some(if is_en { "Story" } else { "Argumento" });
    }
    if lower.contains("desarrollo") || lower == "development" {
        return Some(if is_en { "Development" } else { "Desarrollo" });
    }
    if lower.contains("recepción") || lower.contains("recepcion") || lower == "reception" {
        return Some(if is_en { "Reception" } else { "Recepción" });
    }
    None
}

fn parse_wiki_extract(full_text: &str, ui_lang: &str) -> (String, Vec<GameDetailSection>) {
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
        if let Some(mapped) = map_wiki_section_title(&heading, ui_lang) {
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

fn is_franchise_overview_article(description: &str, extract: &str) -> bool {
    let lead: String = extract.chars().take(260).collect();
    let check = format!("{} {}", description, lead).to_lowercase();
    let franchise_markers = [
        "serie de videojuegos",
        "franquicia de videojuegos",
        "saga de videojuegos",
        "video game series",
        "series of video games",
        "video game franchise",
        "media franchise",
    ];
    franchise_markers.iter().any(|k| check.contains(k))
}

/// Scores a Wikipedia candidate title against the normalized query (lower is better).
/// Exact matches (0) always beat extensions (1), which beat prefix fallbacks (2).
fn rank_wiki_candidate(q_norm: &str, p_norm: &str) -> Option<u8> {
    if q_norm.is_empty() || p_norm.is_empty() {
        return None;
    }
    if p_norm == q_norm {
        return Some(0);
    }
    if p_norm.starts_with(q_norm) {
        return Some(1);
    }
    // Only allow shorter prefix matches when they cover most of the query (e.g. subtitle/edition stripped)
    if q_norm.starts_with(p_norm) && p_norm.len() * 10 >= q_norm.len() * 7 {
        return Some(2);
    }
    None
}

pub fn platform_wiki_terms(platform: &str) -> (&'static str, &'static [&'static str]) {
    match platform.trim().to_uppercase().as_str() {
        "3DS" | "N3DS" => ("Nintendo 3DS", &["nintendo 3ds", "3ds"]),
        "SWITCH" | "NINTENDO_SWITCH" => ("Nintendo Switch", &["nintendo switch", "switch"]),
        "SWITCH2" | "NINTENDO_SWITCH_2" => {
            ("Nintendo Switch 2", &["nintendo switch 2", "switch 2"])
        }
        "N64" | "NINTENDO_64" => ("Nintendo 64", &["nintendo 64", "n64"]),
        "GAMECUBE" | "GC" | "NGC" => ("GameCube", &["gamecube"]),
        "WII" => ("Wii", &["wii"]),
        "WIIU" | "WII_U" => ("Wii U", &["wii u"]),
        "SNES" | "SFC" => (
            "Super Nintendo",
            &["super nintendo", "snes", "super famicom"],
        ),
        "NES" | "FDS" => ("NES", &["nintendo entertainment system", "nes", "famicom"]),
        "NDS" | "DS" => ("Nintendo DS", &["nintendo ds", "nds"]),
        "GBA" => ("Game Boy Advance", &["game boy advance", "gba"]),
        "GBC" => ("Game Boy Color", &["game boy color", "gbc"]),
        "GB" => ("Game Boy", &["game boy"]),
        "PS1" | "PSX" | "PLAYSTATION" => ("PlayStation", &["playstation", "ps1", "psx"]),
        "PS2" => ("PlayStation 2", &["playstation 2", "ps2"]),
        "PS3" => ("PlayStation 3", &["playstation 3", "ps3"]),
        "PS4" => ("PlayStation 4", &["playstation 4", "ps4"]),
        "PSP" => ("PlayStation Portable", &["playstation portable", "psp"]),
        "XBOX" | "XBOX_CLASSIC" => ("Xbox", &["xbox"]),
        "XBOX360" | "X360" => ("Xbox 360", &["xbox 360"]),
        "SMS" | "MASTER_SYSTEM" => ("Master System", &["master system"]),
        "MEGA_DRIVE" | "GENESIS" | "MD" => {
            ("Mega Drive", &["mega drive", "sega genesis", "genesis"])
        }
        "NEOGEO" | "NEO_GEO" => ("Neo Geo", &["neo geo", "neogeo"]),
        "MAME" | "ARCADE" | "FBNEO" => ("arcade", &["arcade"]),
        "PC" | "WINDOWS" | "STEAM" => ("PC", &["microsoft windows", "windows", "pc"]),
        _ => ("", &[]),
    }
}

/// Scores a Wikipedia candidate considering both title similarity and platform relevance.
/// Lower score is better. A candidate mentioning the target platform in its title or snippet
/// is prioritized over an unspecialized/original-platform article.
fn score_wiki_candidate_with_platform(
    page_title: &str,
    snippet: &str,
    q_norm: &str,
    platform_tokens: &[&str],
) -> Option<u8> {
    let clean_page = clean_search_title(page_title);
    let p_norm = normalize_cmp(&clean_page);
    let base_rank = rank_wiki_candidate(q_norm, &p_norm)?;

    if platform_tokens.is_empty() {
        return Some(base_rank * 4 + 2);
    }

    let title_lower = page_title.to_lowercase();
    let snippet_lower = snippet.to_lowercase();

    let title_hits_platform = platform_tokens.iter().any(|t| title_lower.contains(t));
    let snippet_hits_platform = platform_tokens.iter().any(|t| snippet_lower.contains(t));

    // Title platform match (e.g. "Ocarina of Time 3D" for 3DS) wins even over bare exact title
    if title_hits_platform && base_rank <= 1 {
        return Some(base_rank);
    }
    // Snippet platform match (e.g. "Link's Awakening (2019 video game)" for Switch) beats non-matching exact title
    if snippet_hits_platform && base_rank <= 1 {
        return Some(2 + base_rank);
    }
    Some(6 + base_rank * 2)
}

fn query_wiki_search_items(
    client: &reqwest::blocking::Client,
    lang: &str,
    query: &str,
) -> Vec<(String, String)> {
    let search_url = format!(
        "https://{}.wikipedia.org/w/api.php?action=query&list=search&srsearch={}&srlimit=8&format=json",
        lang,
        url_encode(query)
    );
    let Ok(resp) = client
        .get(&search_url)
        .header(
            "User-Agent",
            "NewGamePlus/1.0 (https://github.com/newgameplus)",
        )
        .send()
    else {
        return Vec::new();
    };
    let Ok(sval) = resp.json::<serde_json::Value>() else {
        return Vec::new();
    };
    sval.get("query")
        .and_then(|q| q.get("search"))
        .and_then(|s| s.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|item| {
                    let title = item.get("title")?.as_str()?.to_string();
                    let snippet = item
                        .get("snippet")
                        .and_then(|s| s.as_str())
                        .map(strip_html_to_text)
                        .unwrap_or_default();
                    Some((title, snippet))
                })
                .collect()
        })
        .unwrap_or_default()
}

fn fetch_from_wikipedia(
    title: &str,
    platform: &str,
    lang: &str,
    ui_lang: &str,
) -> Option<GameDetailsPayload> {
    let client = get_http_client();
    let suffix = if lang == "es" {
        "videojuego"
    } else {
        "video game"
    };
    let (plat_label, plat_tokens) = platform_wiki_terms(platform);

    let q_norm = normalize_cmp(title);

    // 1. Search with platform + title first so remakes/remasters surface; only do base search if no strong match found
    let mut raw_results: Vec<(String, String)> = Vec::new();
    if !plat_label.is_empty() {
        raw_results.extend(query_wiki_search_items(
            client,
            lang,
            &format!("{} {} {}", title, plat_label, suffix),
        ));
    }
    let has_strong_plat_match = raw_results.iter().any(|(t, s)| {
        score_wiki_candidate_with_platform(t, s, &q_norm, plat_tokens).is_some_and(|sc| sc <= 3)
    });
    if !has_strong_plat_match {
        let base_results = query_wiki_search_items(client, lang, &format!("{} {}", title, suffix));
        for item in base_results {
            if !raw_results.iter().any(|(t, _)| t == &item.0) {
                raw_results.push(item);
            }
        }
    }

    let mut candidates: Vec<(u8, usize, String)> = raw_results
        .into_iter()
        .enumerate()
        .filter_map(|(idx, (page_title, snippet))| {
            let score =
                score_wiki_candidate_with_platform(&page_title, &snippet, &q_norm, plat_tokens)?;
            Some((score, idx, page_title))
        })
        .collect();
    candidates.sort_by_key(|&(score, idx, _)| (score, idx));

    let mut fallback_payload: Option<GameDetailsPayload> = None;

    for (_, _, page_title) in candidates.iter().take(3) {
        let extract_url = format!(
            "https://{}.wikipedia.org/w/api.php?action=query&prop=extracts|description&explaintext=1&exsectionformat=wiki&redirects=1&titles={}&format=json",
            lang,
            url_encode(page_title)
        );
        let Ok(resp) = client
            .get(&extract_url)
            .header(
                "User-Agent",
                "NewGamePlus/1.0 (https://github.com/newgameplus)",
            )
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
        // Reject generic franchise/series overview articles when searching for a specific game title
        if is_franchise_overview_article(desc, full_extract) {
            continue;
        }

        let (intro, sections) = parse_wiki_extract(full_extract, ui_lang);
        if intro.len() < 40 {
            continue;
        }

        let payload = GameDetailsPayload {
            summary: Some(intro.clone()),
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
            players: None,
            language: Some(ui_lang.to_string()),
        };

        if plat_tokens.is_empty() {
            return Some(payload);
        }

        let lead_check = format!("{} {} {}", page_title, desc, intro).to_lowercase();
        if plat_tokens.iter().any(|t| lead_check.contains(t)) {
            return Some(payload);
        }

        if fallback_payload.is_none() {
            fallback_payload = Some(payload);
        }
    }
    fallback_payload
}

fn fetch_from_screenscraper(title: &str, platform: &str, lang: &str) -> Option<GameDetailsPayload> {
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
        url.push_str(&format!(
            "&ssid={}&sspassword={}",
            url_encode(u),
            url_encode(p)
        ));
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
        let fallback = if lang == "en" { "es" } else { "en" };
        if let Some(text) = pick(lang).or_else(|| pick(fallback)) {
            let players = jeu
                .get("joueurs")
                .and_then(|j| j.get("text"))
                .and_then(|t| t.as_str())
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty());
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
                players,
                language: Some(lang.to_string()),
            });
        }
    }
    None
}

/// Returns cached game details, or fetches them on-demand in the configured app language.
pub fn get_or_fetch_game_details(
    game_id: &str,
    raw_title: &str,
    platform: &str,
    force: bool,
    requested_lang: Option<&str>,
) -> GameDetailsPayload {
    let lang = normalize_details_lang(requested_lang);
    let fallback_lang = if lang == "en" { "es" } else { "en" };

    let existing = with_cache(|map| map.get(game_id).cloned());
    if !force {
        if let Some(cached) = existing.as_ref() {
            let bad_wiki_cache = cached
                .summary
                .as_deref()
                .map(|s| is_non_game_media("", "", s) || is_franchise_overview_article("", s))
                .unwrap_or(false);
            let lang_matches = cached.language.as_deref().unwrap_or("es") == lang;
            if cached.fetched_at > 0
                && cached.schema_version >= CURRENT_SCHEMA_VERSION
                && !bad_wiki_cache
                && lang_matches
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
        fetch_from_steam(&clean, lang)
            .or_else(|| fetch_from_wikipedia(&clean, platform, lang, lang))
            .or_else(|| fetch_from_screenscraper(&clean, platform, lang))
            .or_else(|| fetch_from_wikipedia(&clean, platform, fallback_lang, lang))
    } else {
        fetch_from_wikipedia(&clean, platform, lang, lang)
            .or_else(|| fetch_from_screenscraper(&clean, platform, lang))
            .or_else(|| fetch_from_steam(&clean, lang))
            .or_else(|| fetch_from_wikipedia(&clean, platform, fallback_lang, lang))
    }
    .unwrap_or_else(|| GameDetailsPayload {
        source: Some("none".into()),
        fetched_at: now_secs(),
        schema_version: CURRENT_SCHEMA_VERSION,
        language: Some(lang.to_string()),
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

#[derive(Debug, Clone, Default)]
pub struct OnlineBasicMetadata {
    pub release_year: Option<i32>,
    pub genre: Option<String>,
    pub developer: Option<String>,
    pub publisher: Option<String>,
    pub players: Option<String>,
}

fn extract_year_from_str(s: &str) -> Option<i32> {
    let bytes = s.as_bytes();
    if bytes.len() < 4 {
        return None;
    }
    for i in 0..=bytes.len() - 4 {
        if bytes[i..i + 4].iter().all(|b| b.is_ascii_digit()) {
            if let Ok(y) = std::str::from_utf8(&bytes[i..i + 4])
                .unwrap_or("")
                .parse::<i32>()
            {
                if (1970..=2035).contains(&y) {
                    return Some(y);
                }
            }
        }
    }
    None
}

fn clean_wikitext_value(raw: &str) -> Option<String> {
    let mut s = raw.to_string();
    while let (Some(a), Some(b)) = (s.find("<!--"), s.find("-->")) {
        if b > a {
            s.replace_range(a..b + 3, " ");
        } else {
            break;
        }
    }
    while let Some(a) = s.find("<ref") {
        if let Some(end_rel) = s[a..].find("</ref>") {
            s.replace_range(a..a + end_rel + 6, " ");
        } else if let Some(end_rel) = s[a..].find("/>") {
            s.replace_range(a..a + end_rel + 2, " ");
        } else {
            break;
        }
    }
    let mut cleaned = String::new();
    let mut rest = s.as_str();
    while let Some(start) = rest.find("[[") {
        cleaned.push_str(&rest[..start]);
        let after = &rest[start + 2..];
        if let Some(end) = after.find("]]") {
            let inner = &after[..end];
            let display = inner.rsplit('|').next().unwrap_or(inner);
            cleaned.push_str(display);
            rest = &after[end + 2..];
        } else {
            cleaned.push_str(after);
            rest = "";
            break;
        }
    }
    cleaned.push_str(rest);

    let cleaned = cleaned
        .replace("{{ubl|", "")
        .replace("{{unbulleted list|", "")
        .replace("{{plainlist|", "")
        .replace("{{flatlist|", "")
        .replace("{{hlist|", "")
        .replace("{{", " ")
        .replace("}}", " ")
        .replace("'''", "")
        .replace("''", "")
        .replace("<br />", "\n")
        .replace("<br/>", "\n")
        .replace("<br>", "\n");

    for piece in cleaned.split(['\n', '|', '*', ',']) {
        let trimmed = piece
            .trim()
            .trim_matches(|c: char| c == '[' || c == ']' || c == ':');
        if trimmed.len() >= 2
            && !trimmed.eq_ignore_ascii_case("plainlist")
            && !trimmed.eq_ignore_ascii_case("ubl")
            && !trimmed.eq_ignore_ascii_case("hlist")
            && !trimmed.eq_ignore_ascii_case("flatlist")
            && !trimmed.starts_with("http")
        {
            return Some(trimmed.to_string());
        }
    }
    None
}

pub fn parse_wikipedia_infobox_metadata(wikitext: &str) -> OnlineBasicMetadata {
    let mut out = OnlineBasicMetadata::default();
    let mut current_field: Option<&'static str> = None;
    let mut field_buf = String::new();

    let flush = |field: Option<&'static str>, buf: &str, out: &mut OnlineBasicMetadata| {
        let Some(f) = field else { return };
        match f {
            "released" if out.release_year.is_none() => {
                out.release_year = extract_year_from_str(buf);
            }
            "genre" if out.genre.is_none() => {
                out.genre = clean_wikitext_value(buf);
            }
            "developer" if out.developer.is_none() => {
                out.developer = clean_wikitext_value(buf);
            }
            "publisher" if out.publisher.is_none() => {
                out.publisher = clean_wikitext_value(buf);
            }
            _ => {}
        }
    };

    for line in wikitext.lines() {
        let trimmed = line.trim();
        if trimmed.starts_with('|') {
            if let Some(eq_idx) = trimmed.find('=') {
                flush(current_field, &field_buf, &mut out);
                field_buf.clear();
                let key = trimmed[1..eq_idx].trim().to_lowercase();
                let val = trimmed[eq_idx + 1..].trim();
                current_field = match key.as_str() {
                    "released" | "release" => Some("released"),
                    "genre" | "genres" => Some("genre"),
                    "developer" | "developers" => Some("developer"),
                    "publisher" | "publishers" => Some("publisher"),
                    _ => None,
                };
                if current_field.is_some() {
                    field_buf.push_str(val);
                    field_buf.push('\n');
                }
                continue;
            }
        }
        if current_field.is_some() {
            if trimmed.starts_with("}}") {
                flush(current_field, &field_buf, &mut out);
                field_buf.clear();
                current_field = None;
            } else {
                field_buf.push_str(trimmed);
                field_buf.push('\n');
            }
        }
    }
    flush(current_field, &field_buf, &mut out);
    out
}

fn fetch_basic_metadata_from_steam(title: &str) -> Option<OnlineBasicMetadata> {
    let client = get_http_client();
    let search_url = format!(
        "https://store.steampowered.com/api/storesearch/?term={}&l=english&cc=US",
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

    let details_url = format!(
        "https://store.steampowered.com/api/appdetails?appids={}&l=english",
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
    if !entry
        .get("success")
        .and_then(|v| v.as_bool())
        .unwrap_or(false)
    {
        return None;
    }
    let data = entry.get("data")?;

    let release_year = data
        .get("release_date")
        .and_then(|r| r.get("date"))
        .and_then(|d| d.as_str())
        .and_then(extract_year_from_str);

    let genre = data
        .get("genres")
        .and_then(|g| g.as_array())
        .and_then(|arr| arr.first())
        .and_then(|item| item.get("description"))
        .and_then(|d| d.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    let developer = data
        .get("developers")
        .and_then(|d| d.as_array())
        .and_then(|arr| arr.first())
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    let publisher = data
        .get("publishers")
        .and_then(|p| p.as_array())
        .and_then(|arr| arr.first())
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    let players = parse_steam_players(
        data.get("categories")
            .and_then(|c| c.as_array())
            .map(|v| v.as_slice()),
    );

    if release_year.is_some() || genre.is_some() || developer.is_some() {
        Some(OnlineBasicMetadata {
            release_year,
            genre,
            developer,
            publisher,
            players,
        })
    } else {
        None
    }
}

fn fetch_basic_metadata_from_wikipedia(title: &str, platform: &str) -> Option<OnlineBasicMetadata> {
    let client = get_http_client();
    let (plat_label, plat_tokens) = platform_wiki_terms(platform);
    let mut raw_results: Vec<(String, String)> = Vec::new();
    if !plat_label.is_empty() {
        raw_results.extend(query_wiki_search_items(
            client,
            "en",
            &format!("{} {} video game", title, plat_label),
        ));
    }
    for item in query_wiki_search_items(client, "en", &format!("{} video game", title)) {
        if !raw_results.iter().any(|(t, _)| t == &item.0) {
            raw_results.push(item);
        }
    }

    let q_norm = normalize_cmp(title);
    let mut scored: Vec<(u8, usize, String)> = raw_results
        .into_iter()
        .enumerate()
        .filter_map(|(idx, (page_title, snippet))| {
            let score =
                score_wiki_candidate_with_platform(&page_title, &snippet, &q_norm, plat_tokens)?;
            Some((score, idx, page_title))
        })
        .collect();
    scored.sort_by_key(|&(s, idx, _)| (s, idx));

    let page_title = scored.into_iter().next()?.2;
    let content_url = format!(
        "https://en.wikipedia.org/w/api.php?action=query&prop=revisions&rvprop=content&rvsection=0&titles={}&format=json&formatversion=2",
        url_encode(&page_title)
    );
    let content_val = client
        .get(&content_url)
        .header("User-Agent", "NewGamePlus/1.0")
        .send()
        .ok()?
        .json::<serde_json::Value>()
        .ok()?;
    let wikitext = content_val
        .get("query")?
        .get("pages")?
        .as_array()?
        .first()?
        .get("revisions")?
        .as_array()?
        .first()?
        .get("content")?
        .as_str()?;

    let meta = parse_wikipedia_infobox_metadata(wikitext);
    if meta.release_year.is_some() || meta.genre.is_some() || meta.developer.is_some() {
        Some(meta)
    } else {
        None
    }
}

/// Consulta fuentes online gratuitas (Steam Store + Wikipedia Infobox) para completar
/// año, género, desarrollador y publisher de juegos modernos o sin match en libretrodb.
pub fn fetch_online_basic_metadata(title: &str, platform: &str) -> Option<OnlineBasicMetadata> {
    let clean = clean_search_title(title);
    if clean.len() < 2 {
        return None;
    }

    let mut acc = OnlineBasicMetadata::default();
    let prefer_steam = matches!(
        platform.to_uppercase().as_str(),
        "PC" | "WINDOWS" | "SWITCH" | "PS4" | "XBOX360" | "PS3"
    );

    if prefer_steam {
        if let Some(s) = fetch_basic_metadata_from_steam(&clean) {
            acc = s;
        }
    }

    if acc.release_year.is_none() || acc.genre.is_none() || acc.developer.is_none() {
        if let Some(w) = fetch_basic_metadata_from_wikipedia(&clean, platform) {
            if acc.release_year.is_none() {
                acc.release_year = w.release_year;
            }
            if acc.genre.is_none() {
                acc.genre = w.genre;
            }
            if acc.developer.is_none() {
                acc.developer = w.developer;
            }
            if acc.publisher.is_none() {
                acc.publisher = w.publisher;
            }
        }
    }

    if acc.release_year.is_some() || acc.genre.is_some() || acc.developer.is_some() {
        Some(acc)
    } else {
        None
    }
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
        assert!(!titles_match_strict(
            "Super Mario World",
            "Super Mario Bros."
        ));
        assert!(!titles_match_strict(
            "Donkey Kong Country",
            "Donkey Kong 64"
        ));
    }

    #[test]
    fn translates_steam_review_labels() {
        assert_eq!(
            translate_steam_review_desc("Overwhelmingly Positive"),
            "Extremadamente positivas"
        );
        assert_eq!(
            translate_steam_review_desc("Very Positive"),
            "Muy positivas"
        );
        assert_eq!(translate_steam_review_desc("Mixed"), "Variadas");
    }

    #[test]
    fn parses_steam_player_categories() {
        let sp = vec![serde_json::json!({"id": 2, "description": "Single-player"})];
        assert_eq!(parse_steam_players(Some(&sp)).as_deref(), Some("1"));

        let coop = vec![
            serde_json::json!({"id": 2, "description": "Single-player"}),
            serde_json::json!({"id": 38, "description": "Online Co-op"}),
        ];
        assert_eq!(parse_steam_players(Some(&coop)).as_deref(), Some("Co-op"));

        let mp = vec![
            serde_json::json!({"id": 1, "description": "Multi-player"}),
            serde_json::json!({"id": 9, "description": "Co-op"}),
        ];
        assert_eq!(
            parse_steam_players(Some(&mp)).as_deref(),
            Some("Multijugador / Co-op")
        );
    }

    #[test]
    fn ranks_exact_wiki_titles_above_franchise_prefixes() {
        let q = normalize_cmp("Mario Kart World");
        assert_eq!(
            rank_wiki_candidate(&q, &normalize_cmp("Mario Kart World")),
            Some(0)
        );
        // "Mario Kart" (9 chars) is too short vs "Mario Kart World" (14 chars) -> rejected
        assert_eq!(rank_wiki_candidate(&q, &normalize_cmp("Mario Kart")), None);
        // Extension (rank 1) still ranks strictly below exact match (rank 0)
        assert_eq!(
            rank_wiki_candidate(&q, &normalize_cmp("Mario Kart World Deluxe")),
            Some(1)
        );
        assert!(is_franchise_overview_article(
            "",
            "Mario Kart es una serie de videojuegos de carreras basada en la franquicia Mario."
        ));
        assert!(!is_franchise_overview_article(
            "",
            "Mario Kart World es un videojuego de carreras desarrollado por Nintendo para Nintendo Switch 2."
        ));
    }

    #[test]
    fn prefers_platform_specific_remake_articles() {
        let q = normalize_cmp("The Legend of Zelda: Ocarina of Time");
        let (_, tokens_3ds) = platform_wiki_terms("3DS");
        let score_3d = score_wiki_candidate_with_platform(
            "The Legend of Zelda: Ocarina of Time 3D",
            "action-adventure game for the Nintendo 3DS",
            &q,
            tokens_3ds,
        )
        .unwrap();
        let score_n64 = score_wiki_candidate_with_platform(
            "The Legend of Zelda: Ocarina of Time",
            "action-adventure game for the Nintendo 64",
            &q,
            tokens_3ds,
        )
        .unwrap();
        assert!(score_3d < score_n64);

        let q_la = normalize_cmp("The Legend of Zelda: Link's Awakening");
        let (_, tokens_sw) = platform_wiki_terms("SWITCH");
        let score_2019 = score_wiki_candidate_with_platform(
            "The Legend of Zelda: Link's Awakening (2019 video game)",
            "remake developed for the Nintendo Switch",
            &q_la,
            tokens_sw,
        )
        .unwrap();
        let score_1993 = score_wiki_candidate_with_platform(
            "The Legend of Zelda: Link's Awakening",
            "1993 action-adventure game for Game Boy",
            &q_la,
            tokens_sw,
        )
        .unwrap();
        assert!(score_2019 < score_1993);
    }

    #[test]
    fn normalizes_requested_language() {
        assert_eq!(normalize_details_lang(Some("en")), "en");
        assert_eq!(normalize_details_lang(Some("en-US")), "en");
        assert_eq!(normalize_details_lang(Some("es")), "es");
        assert_eq!(normalize_details_lang(Some("es-AR")), "es");
        assert_eq!(normalize_details_lang(None), "es");
    }
}
