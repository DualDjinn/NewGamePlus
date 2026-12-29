use aes::cipher::{generic_array::GenericArray, BlockDecrypt, KeyInit};
use aes::Aes128;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;
use std::fs::{self, File};
use std::io::{Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};

use crate::emulator::standalone::{eden_nand_user_registered, get_eden_exe};
use crate::state::storage::get_data_dir;

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct InstalledNspRecord {
    pub id: String,
    pub file_name: String,
    pub title_id: Option<String>,
    /// "update" | "dlc" | "base" | "unknown"
    pub kind: String,
    pub installed_at: u64,
    pub total_bytes: u64,
    pub nca_count: usize,
    /// Relative paths under `user/nand/user/Contents/registered/`
    pub nca_rel_paths: Vec<String>,
}

#[derive(Serialize, Clone, Debug)]
pub struct NspInstallResult {
    pub installed: Vec<InstalledNspRecord>,
    pub warnings: Vec<String>,
    pub total_ncas: usize,
    pub total_bytes: u64,
}

#[derive(Serialize, Clone, Debug)]
pub struct NspInstallProgress {
    pub file_name: String,
    pub file_index: usize,
    pub total_files: usize,
    pub bytes_done: u64,
    pub bytes_total: u64,
    pub percent: u8,
    pub stage: String,
}

#[derive(Debug, Clone)]
pub struct Pfs0Entry {
    pub name: String,
    pub offset: u64,
    pub size: u64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TicketInfo {
    pub rights_id: [u8; 16],
    pub encrypted_title_key: [u8; 16],
    pub title_key_type: u8,
    pub key_generation: u8,
}

/// Parses a Switch PFS0 (`.nsp`) archive header and returns its file table with absolute byte offsets.
pub fn parse_pfs0_entries<R: Read + Seek>(reader: &mut R) -> Result<Vec<Pfs0Entry>, String> {
    let mut header = [0u8; 16];
    reader
        .seek(SeekFrom::Start(0))
        .map_err(|e| format!("Error buscando inicio de NSP: {}", e))?;
    reader
        .read_exact(&mut header)
        .map_err(|e| format!("Archivo NSP demasiado pequeño o corrupto: {}", e))?;

    if &header[0..4] != b"PFS0" {
        return Err("El archivo no es un contenedor NSP (PFS0) válido.".into());
    }

    let file_count = u32::from_le_bytes([header[4], header[5], header[6], header[7]]) as usize;
    let string_table_size =
        u32::from_le_bytes([header[8], header[9], header[10], header[11]]) as usize;

    if file_count == 0 || file_count > 10_000 {
        return Err(format!(
            "Cantidad de entradas inválida en NSP: {}",
            file_count
        ));
    }
    if string_table_size > 16 * 1024 * 1024 {
        return Err("Tabla de nombres de NSP demasiado grande.".into());
    }

    let mut entry_buf = vec![0u8; file_count * 24];
    reader
        .read_exact(&mut entry_buf)
        .map_err(|e| format!("Error leyendo tabla de archivos NSP: {}", e))?;

    let mut str_table = vec![0u8; string_table_size];
    reader
        .read_exact(&mut str_table)
        .map_err(|e| format!("Error leyendo nombres de archivos NSP: {}", e))?;

    let data_start = 16u64 + (file_count as u64) * 24 + (string_table_size as u64);
    let mut entries = Vec::with_capacity(file_count);

    for i in 0..file_count {
        let off = i * 24;
        let rel_offset = u64::from_le_bytes(entry_buf[off..off + 8].try_into().unwrap());
        let size = u64::from_le_bytes(entry_buf[off + 8..off + 16].try_into().unwrap());
        let str_off =
            u32::from_le_bytes(entry_buf[off + 16..off + 20].try_into().unwrap()) as usize;

        if str_off >= str_table.len() {
            return Err("Offset de nombre fuera de rango en NSP.".into());
        }
        let end = str_table[str_off..]
            .iter()
            .position(|&b| b == 0)
            .map(|p| str_off + p)
            .unwrap_or(str_table.len());
        let name = String::from_utf8_lossy(&str_table[str_off..end]).to_string();

        entries.push(Pfs0Entry {
            name,
            offset: data_start + rel_offset,
            size,
        });
    }

    Ok(entries)
}

/// Decodes a 32-char hex string into 16 bytes.
fn decode_hex_16(hex_str: &str) -> Option<[u8; 16]> {
    let clean = hex_str.trim();
    if clean.len() != 32 {
        return None;
    }
    let mut out = [0u8; 16];
    for i in 0..16 {
        out[i] = u8::from_str_radix(&clean[i * 2..i * 2 + 2], 16).ok()?;
    }
    Some(out)
}

fn encode_hex_lower(bytes: &[u8]) -> String {
    let mut s = String::with_capacity(bytes.len() * 2);
    for &b in bytes {
        s.push_str(&format!("{:02x}", b));
    }
    s
}

/// Computes the Switch HOS / Yuzu / Eden `registered` bucket path (`000000XX/<32hex>.nca`)
/// from the 16-byte NCA ID: `SHA-256(nca_id_bytes)[0]`.
///
/// Note: Inside a `.nsp` (PFS0) archive, metadata NCAs are named `<id>.cnmt.nca`,
/// but inside Eden/Yuzu's `registered/000000XX/` buckets, `RegisteredCache` expects
/// ALL NCAs (including CNMT metadata NCAs) to be named `<id>.nca` without `.cnmt`.
pub fn nca_registered_rel_path(nca_filename: &str) -> Result<String, String> {
    let lower = nca_filename.to_lowercase();
    let stem = if lower.ends_with(".cnmt.nca") {
        lower.trim_end_matches(".cnmt.nca")
    } else if lower.ends_with(".nca") {
        lower.trim_end_matches(".nca")
    } else {
        return Err(format!("No es un archivo NCA: {}", nca_filename));
    };

    let nca_id = decode_hex_16(stem)
        .ok_or_else(|| format!("ID de NCA inválido (se esperaban 32 hex): {}", nca_filename))?;
    let hash = Sha256::digest(nca_id);
    let bucket = format!("000000{:02X}", hash[0]);
    Ok(format!("{}/{}.nca", bucket, stem))
}

/// Parses a Switch `.tik` ticket binary to extract Rights ID, encrypted Title Key, and key generation.
pub fn parse_ticket(data: &[u8]) -> Result<TicketInfo, String> {
    if data.len() < 4 {
        return Err("Archivo .tik demasiado pequeño.".into());
    }
    let sig_type = u32::from_le_bytes([data[0], data[1], data[2], data[3]]);
    let body_offset: usize = match sig_type {
        0x00010000 | 0x00010003 => 0x240, // RSA-4096 (4 + 0x200 + 0x3C)
        0x00010001 | 0x00010004 => 0x140, // RSA-2048 (4 + 0x100 + 0x3C) — standard Switch
        0x00010002 | 0x00010005 => 0x80,  // ECDSA    (4 + 0x3C  + 0x40)
        _ => {
            return Err(format!(
                "Tipo de firma .tik desconocido: 0x{:08X}",
                sig_type
            ))
        }
    };

    if data.len() < body_offset + 0x170 {
        return Err("Archivo .tik truncado.".into());
    }

    let mut encrypted_title_key = [0u8; 16];
    encrypted_title_key.copy_from_slice(&data[body_offset + 0x40..body_offset + 0x50]);

    let title_key_type = data[body_offset + 0x141];
    let key_generation = data[body_offset + 0x145];

    let mut rights_id = [0u8; 16];
    rights_id.copy_from_slice(&data[body_offset + 0x160..body_offset + 0x170]);

    Ok(TicketInfo {
        rights_id,
        encrypted_title_key,
        title_key_type,
        key_generation,
    })
}

/// Loads `key = hex` pairs from `prod.keys`.
pub fn load_prod_keys(prod_keys_path: &Path) -> BTreeMap<String, [u8; 16]> {
    let mut map = BTreeMap::new();
    let Ok(content) = fs::read_to_string(prod_keys_path) else {
        return map;
    };
    for line in content.lines() {
        let line = line.trim();
        if line.is_empty() || line.starts_with('#') || line.starts_with(';') {
            continue;
        }
        if let Some((k, v)) = line.split_once('=') {
            if let Some(bytes) = decode_hex_16(v) {
                map.insert(k.trim().to_lowercase(), bytes);
            }
        }
    }
    map
}

/// Decrypts a common Switch ticket's title key using `titlekek_XX` from `prod.keys`.
pub fn decrypt_ticket_title_key(
    ticket: &TicketInfo,
    prod_keys: &BTreeMap<String, [u8; 16]>,
) -> Result<[u8; 16], String> {
    if ticket.title_key_type != 0 {
        return Err("Ticket personalizado (no común); requiere consola de origen.".into());
    }
    let rev = ticket.key_generation.saturating_sub(1);
    let key_name = format!("titlekek_{:02x}", rev);
    let kek = prod_keys.get(&key_name).ok_or_else(|| {
        format!(
            "Falta '{}' en prod.keys para desencriptar el ticket.",
            key_name
        )
    })?;

    let cipher = Aes128::new(GenericArray::from_slice(kek));
    let mut block = GenericArray::clone_from_slice(&ticket.encrypted_title_key);
    cipher.decrypt_block(&mut block);

    let mut out = [0u8; 16];
    out.copy_from_slice(&block);
    Ok(out)
}

/// Merges `<rights_id> = <title_key>` entries into Eden's `user/keys/title.keys_autogenerated`.
pub fn merge_title_keys(keys_dir: &Path, new_entries: &[(String, String)]) -> Result<(), String> {
    if new_entries.is_empty() {
        return Ok(());
    }
    fs::create_dir_all(keys_dir).map_err(|e| e.to_string())?;
    let target = keys_dir.join("title.keys_autogenerated");

    let mut existing = BTreeMap::<String, String>::new();
    if let Ok(content) = fs::read_to_string(&target) {
        for line in content.lines() {
            let line = line.trim();
            if let Some((k, v)) = line.split_once('=') {
                let rk = k.trim().to_lowercase();
                let rv = v.trim().to_lowercase();
                if rk.len() == 32 && rv.len() == 32 {
                    existing.insert(rk, rv);
                }
            }
        }
    }

    for (rk, rv) in new_entries {
        existing.insert(rk.to_lowercase(), rv.to_lowercase());
    }

    let mut out = String::new();
    for (k, v) in existing {
        out.push_str(&format!("{} = {}\n", k, v));
    }
    fs::write(&target, out).map_err(|e| format!("Error guardando title.keys_autogenerated: {}", e))
}

/// Classifies a 16-char Switch Title ID:
/// - ends with `000` -> `"base"`
/// - ends with `800` -> `"update"`
/// - otherwise       -> `"dlc"`
pub fn classify_title_id(title_id: &str) -> &'static str {
    let upper = title_id.trim().to_uppercase();
    if upper.len() != 16 {
        return "unknown";
    }
    if upper.ends_with("000") {
        "base"
    } else if upper.ends_with("800") {
        "update"
    } else {
        "dlc"
    }
}

fn extract_title_id_from_filename(file_name: &str) -> Option<String> {
    let upper = file_name.to_uppercase();
    let bytes = upper.as_bytes();
    for i in 0..bytes.len().saturating_sub(15) {
        if &bytes[i..i + 4] == b"0100" && bytes[i..i + 16].iter().all(|b| b.is_ascii_hexdigit()) {
            let before_ok = i == 0 || !bytes[i - 1].is_ascii_hexdigit();
            let after_ok = i + 16 == bytes.len() || !bytes[i + 16].is_ascii_hexdigit();
            if before_ok && after_ok {
                return Some(upper[i..i + 16].to_string());
            }
        }
    }
    None
}

fn manifest_path_in(data_dir: &Path) -> PathBuf {
    data_dir.join("eden_installed_nsp.json")
}

pub fn load_manifest_in(data_dir: &Path) -> Vec<InstalledNspRecord> {
    let p = manifest_path_in(data_dir);
    let Ok(raw) = fs::read_to_string(p) else {
        return Vec::new();
    };
    serde_json::from_str(&raw).unwrap_or_default()
}

fn save_manifest_in(data_dir: &Path, records: &[InstalledNspRecord]) -> Result<(), String> {
    fs::create_dir_all(data_dir).map_err(|e| e.to_string())?;
    let json = serde_json::to_string_pretty(records).map_err(|e| e.to_string())?;
    fs::write(manifest_path_in(data_dir), json).map_err(|e| e.to_string())
}

/// Installs one or more `.nsp` files directly into Eden's NAND (`base/user/nand/user/Contents/registered/`),
/// decrypting any `.tik` tickets using `base/user/keys/prod.keys`.
pub fn install_nsp_files_in<F>(
    files: &[String],
    eden_base: &Path,
    data_dir: &Path,
    mut on_progress: F,
) -> Result<NspInstallResult, String>
where
    F: FnMut(NspInstallProgress),
{
    if files.is_empty() {
        return Err("No se seleccionaron archivos .nsp.".into());
    }

    let registered_dir = eden_nand_user_registered(eden_base);
    fs::create_dir_all(&registered_dir).map_err(|e| e.to_string())?;

    let keys_dir = eden_base.join("user").join("keys");
    let prod_keys = load_prod_keys(&keys_dir.join("prod.keys"));

    let mut manifest = load_manifest_in(data_dir);
    let mut installed = Vec::new();
    let mut warnings = Vec::new();
    let mut grand_total_ncas = 0usize;
    let mut grand_total_bytes = 0u64;
    let total_files = files.len();

    for (file_index, file_str) in files.iter().enumerate() {
        let src_path = Path::new(file_str);
        let ext = src_path
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("")
            .to_lowercase();

        if ext != "nsp" {
            return Err(format!(
                "Formato '{}' no soportado para instalación directa sin Eden (solo .nsp): {}",
                ext,
                src_path.display()
            ));
        }
        if !src_path.is_file() {
            return Err(format!("Archivo no encontrado: {}", src_path.display()));
        }

        let file_name = src_path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("package.nsp")
            .to_string();

        let mut reader =
            File::open(src_path).map_err(|e| format!("Error abriendo {}: {}", file_name, e))?;
        let entries = parse_pfs0_entries(&mut reader)?;

        let nca_entries: Vec<&Pfs0Entry> = entries
            .iter()
            .filter(|e| e.name.to_lowercase().ends_with(".nca"))
            .collect();
        let tik_entries: Vec<&Pfs0Entry> = entries
            .iter()
            .filter(|e| e.name.to_lowercase().ends_with(".tik"))
            .collect();

        if nca_entries.is_empty() {
            return Err(format!(
                "{} no contiene archivos .nca instalables.",
                file_name
            ));
        }

        let file_total_bytes: u64 = nca_entries.iter().map(|e| e.size).sum();
        let mut file_done_bytes: u64 = 0;

        on_progress(NspInstallProgress {
            file_name: file_name.clone(),
            file_index,
            total_files,
            bytes_done: 0,
            bytes_total: file_total_bytes,
            percent: 0,
            stage: "extracting".into(),
        });

        let mut extracted_rel_paths = Vec::with_capacity(nca_entries.len());
        let mut buf = vec![0u8; 256 * 1024];

        for nca in &nca_entries {
            let rel_path = nca_registered_rel_path(&nca.name)?;
            let dest_path = registered_dir.join(&rel_path);
            if let Some(parent) = dest_path.parent() {
                fs::create_dir_all(parent).map_err(|e| e.to_string())?;
            }

            reader
                .seek(SeekFrom::Start(nca.offset))
                .map_err(|e| format!("Error buscando NCA {}: {}", nca.name, e))?;

            let mut out = File::create(&dest_path)
                .map_err(|e| format!("Error creando {}: {}", dest_path.display(), e))?;

            let mut remaining = nca.size;
            let mut last_pct: u8 = 255;

            while remaining > 0 {
                let to_read = (remaining as usize).min(buf.len());
                let n = reader
                    .read(&mut buf[..to_read])
                    .map_err(|e| format!("Error leyendo {}: {}", nca.name, e))?;
                if n == 0 {
                    return Err(format!("Fin de archivo inesperado leyendo {}", nca.name));
                }
                out.write_all(&buf[..n])
                    .map_err(|e| format!("Error escribiendo {}: {}", dest_path.display(), e))?;
                remaining -= n as u64;
                file_done_bytes += n as u64;

                let pct = (file_done_bytes * 100)
                    .checked_div(file_total_bytes)
                    .map_or(100, |v| v.min(100) as u8);
                if pct != last_pct {
                    last_pct = pct;
                    on_progress(NspInstallProgress {
                        file_name: file_name.clone(),
                        file_index,
                        total_files,
                        bytes_done: file_done_bytes,
                        bytes_total: file_total_bytes,
                        percent: pct,
                        stage: "extracting".into(),
                    });
                }
            }

            extracted_rel_paths.push(rel_path);
        }

        // Process tickets (.tik) -> decrypt title key & write to title.keys_autogenerated
        let mut detected_title_id = extract_title_id_from_filename(&file_name);
        let mut new_title_keys: Vec<(String, String)> = Vec::new();

        for tik in &tik_entries {
            if tik.size > 64 * 1024 {
                continue;
            }
            let mut tik_bytes = vec![0u8; tik.size as usize];
            reader
                .seek(SeekFrom::Start(tik.offset))
                .map_err(|e| format!("Error buscando ticket {}: {}", tik.name, e))?;
            reader
                .read_exact(&mut tik_bytes)
                .map_err(|e| format!("Error leyendo ticket {}: {}", tik.name, e))?;

            match parse_ticket(&tik_bytes) {
                Ok(info) => {
                    let rights_hex = encode_hex_lower(&info.rights_id);
                    if detected_title_id.is_none() {
                        detected_title_id = Some(rights_hex[..16].to_uppercase());
                    }
                    match decrypt_ticket_title_key(&info, &prod_keys) {
                        Ok(dec_key) => {
                            new_title_keys.push((rights_hex, encode_hex_lower(&dec_key)));
                        }
                        Err(w) => {
                            warnings.push(format!("{}: {}", file_name, w));
                        }
                    }
                }
                Err(w) => {
                    warnings.push(format!("{} ({}): {}", file_name, tik.name, w));
                }
            }
        }

        if !new_title_keys.is_empty() {
            merge_title_keys(&keys_dir, &new_title_keys)?;
        }

        let kind = detected_title_id
            .as_deref()
            .map(classify_title_id)
            .unwrap_or("unknown")
            .to_string();

        let now_secs = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_secs())
            .unwrap_or(0);

        let id = format!(
            "{:x}",
            md5::compute(format!("{}:{:?}", file_name, extracted_rel_paths))
        );

        let record = InstalledNspRecord {
            id: id.clone(),
            file_name: file_name.clone(),
            title_id: detected_title_id,
            kind,
            installed_at: now_secs,
            total_bytes: file_total_bytes,
            nca_count: extracted_rel_paths.len(),
            nca_rel_paths: extracted_rel_paths,
        };

        // Replace previous manifest record with the same ID or file_name
        manifest.retain(|r| r.id != id && r.file_name != record.file_name);
        manifest.insert(0, record.clone());

        grand_total_ncas += record.nca_count;
        grand_total_bytes += record.total_bytes;
        installed.push(record);
    }

    save_manifest_in(data_dir, &manifest)?;

    on_progress(NspInstallProgress {
        file_name: String::new(),
        file_index: total_files,
        total_files,
        bytes_done: grand_total_bytes,
        bytes_total: grand_total_bytes,
        percent: 100,
        stage: "done".into(),
    });

    Ok(NspInstallResult {
        installed,
        warnings,
        total_ncas: grand_total_ncas,
        total_bytes: grand_total_bytes,
    })
}

/// Removes an installed NSP package's NCAs from Eden's NAND and deletes its manifest record.
pub fn uninstall_nsp_in(
    record_id: &str,
    eden_base: &Path,
    data_dir: &Path,
) -> Result<Vec<InstalledNspRecord>, String> {
    let mut manifest = load_manifest_in(data_dir);
    let pos = manifest
        .iter()
        .position(|r| r.id == record_id)
        .ok_or_else(|| "Paquete instalado no encontrado.".to_string())?;
    let record = manifest.remove(pos);

    let registered_dir = eden_nand_user_registered(eden_base);
    for rel in &record.nca_rel_paths {
        let p = registered_dir.join(rel);
        if p.is_file() {
            let _ = fs::remove_file(&p);
        }
    }

    save_manifest_in(data_dir, &manifest)?;
    Ok(manifest)
}

pub fn list_installed_nsp() -> Vec<InstalledNspRecord> {
    load_manifest_in(&get_data_dir())
}

pub fn uninstall_nsp(record_id: &str) -> Result<Vec<InstalledNspRecord>, String> {
    let exe = get_eden_exe();
    let base = exe
        .parent()
        .ok_or_else(|| "No se pudo resolver la carpeta de Eden.".to_string())?;
    uninstall_nsp_in(record_id, base, &get_data_dir())
}

#[cfg(test)]
mod nsp_installer_tests {
    use super::*;
    use aes::cipher::BlockEncrypt;
    use std::io::Cursor;

    fn build_synthetic_pfs0(files: &[(&str, &[u8])]) -> Vec<u8> {
        let mut str_table = Vec::new();
        let mut str_offsets = Vec::new();
        for (name, _) in files {
            str_offsets.push(str_table.len() as u32);
            str_table.extend_from_slice(name.as_bytes());
            str_table.push(0);
        }

        let mut out = Vec::new();
        out.extend_from_slice(b"PFS0");
        out.extend_from_slice(&(files.len() as u32).to_le_bytes());
        out.extend_from_slice(&(str_table.len() as u32).to_le_bytes());
        out.extend_from_slice(&0u32.to_le_bytes());

        let mut data_off: u64 = 0;
        for (i, (_, content)) in files.iter().enumerate() {
            out.extend_from_slice(&data_off.to_le_bytes());
            out.extend_from_slice(&(content.len() as u64).to_le_bytes());
            out.extend_from_slice(&str_offsets[i].to_le_bytes());
            out.extend_from_slice(&0u32.to_le_bytes());
            data_off += content.len() as u64;
        }

        out.extend_from_slice(&str_table);
        for (_, content) in files {
            out.extend_from_slice(content);
        }
        out
    }

    fn build_synthetic_ticket(
        rights_id: [u8; 16],
        plain_title_key: [u8; 16],
        titlekek: [u8; 16],
        key_gen: u8,
    ) -> Vec<u8> {
        let mut tik = vec![0u8; 0x2C0];
        tik[0..4].copy_from_slice(&0x00010004u32.to_le_bytes()); // RSA-2048 -> body @ 0x140

        // Encrypt title key with AES-128-ECB using titlekek
        let cipher = Aes128::new(GenericArray::from_slice(&titlekek));
        let mut block = GenericArray::clone_from_slice(&plain_title_key);
        cipher.encrypt_block(&mut block);
        tik[0x180..0x190].copy_from_slice(&block);

        tik[0x140 + 0x141] = 0; // common ticket
        tik[0x140 + 0x145] = key_gen;
        tik[0x2A0..0x2B0].copy_from_slice(&rights_id);
        tik
    }

    #[test]
    fn parses_pfs0_and_computes_nca_bucket() {
        let nca_name = "0123456789abcdef0123456789abcdef.nca";
        let cnmt_name = "fedcba9876543210fedcba9876543210.cnmt.nca";
        let blob = build_synthetic_pfs0(&[(nca_name, b"hello-nca"), (cnmt_name, b"meta-nca")]);

        let entries = parse_pfs0_entries(&mut Cursor::new(&blob)).expect("valid PFS0");
        assert_eq!(entries.len(), 2);
        assert_eq!(entries[0].name, nca_name);
        assert_eq!(entries[0].size, 9);
        assert_eq!(entries[1].name, cnmt_name);

        let rel = nca_registered_rel_path(nca_name).expect("valid nca path");
        assert!(rel.starts_with("000000"));
        assert!(rel.ends_with(&format!("/{}", nca_name)));

        let rel_cnmt = nca_registered_rel_path(cnmt_name).expect("valid cnmt path");
        assert!(rel_cnmt.starts_with("000000"));
        assert!(
            rel_cnmt.ends_with("/fedcba9876543210fedcba9876543210.nca"),
            "cnmt.nca must be stored as <id>.nca inside 000000XX bucket, got: {}",
            rel_cnmt
        );
    }

    #[test]
    fn installs_nsp_decrypts_ticket_and_uninstalls_cleanly() {
        let tmp = std::env::temp_dir().join(format!(
            "ngplus_nsp_test_{}_{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let eden_base = tmp.join("eden");
        let data_dir = tmp.join("data");
        let keys_dir = eden_base.join("user").join("keys");
        fs::create_dir_all(&keys_dir).unwrap();

        let titlekek = [0x11u8; 16];
        let plain_key = [0xAAu8; 16];
        let rights_id = [
            0x01, 0x00, 0x00, 0x00, 0x00, 0x01, 0x08, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
            0x00, 0x03,
        ];

        fs::write(
            keys_dir.join("prod.keys"),
            format!("titlekek_02 = {}\n", encode_hex_lower(&titlekek)),
        )
        .unwrap();

        let tik_bytes = build_synthetic_ticket(rights_id, plain_key, titlekek, 3);
        let nca_name = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.nca";
        let nsp_bytes =
            build_synthetic_pfs0(&[(nca_name, b"NCA-PAYLOAD-12345"), ("test.tik", &tik_bytes)]);
        let nsp_path = tmp.join("Super Mario Odyssey [0100000000010800][v196608].nsp");
        fs::write(&nsp_path, &nsp_bytes).unwrap();

        let mut progress_seen = 0;
        let res = install_nsp_files_in(
            &[nsp_path.to_string_lossy().to_string()],
            &eden_base,
            &data_dir,
            |_| progress_seen += 1,
        )
        .expect("install succeeds");

        assert!(progress_seen >= 2);
        assert!(res.warnings.is_empty(), "warnings: {:?}", res.warnings);
        assert_eq!(res.total_ncas, 1);
        assert_eq!(res.installed.len(), 1);
        assert_eq!(res.installed[0].kind, "update");
        assert_eq!(
            res.installed[0].title_id.as_deref(),
            Some("0100000000010800")
        );

        // Verify NCA exists in registered bucket
        let nca_full =
            eden_nand_user_registered(&eden_base).join(&res.installed[0].nca_rel_paths[0]);
        assert_eq!(fs::read(&nca_full).unwrap(), b"NCA-PAYLOAD-12345");

        // Verify decrypted title key was written to title.keys_autogenerated
        let autogen = fs::read_to_string(keys_dir.join("title.keys_autogenerated")).unwrap();
        assert!(autogen.contains(&format!(
            "{} = {}",
            encode_hex_lower(&rights_id),
            encode_hex_lower(&plain_key)
        )));

        // Uninstall and verify NCA & manifest entry are removed
        let remaining = uninstall_nsp_in(&res.installed[0].id, &eden_base, &data_dir).unwrap();
        assert!(remaining.is_empty());
        assert!(!nca_full.exists());

        let _ = fs::remove_dir_all(&tmp);
    }
}
