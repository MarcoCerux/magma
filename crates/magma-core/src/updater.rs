//! Signed Release Manifest & Atomic Auto-Updater con Rollback (`KZ-011` / `RM-05` — target `v0.4.0-pilot`).
//!
//! Pure Rust `std`, zero dipendenze Cargo esterne:
//! - Formato canonico `magma-release:v1|...` identico byte-per-byte al runtime Node.js per firma/verifica EIP-191;
//! - Confronto SemVer core con supporto prefisso `v` e suffissi pre-release (`-p2p`, `-pilot`, `-beta`);
//! - Macchina a stati deterministica (`UpdateDecision`) protetta dal feature flag `MAGMA_FF_SIGNED_RELEASE_UPDATER`;
//! - Swap atomico cross-platform (Windows + POSIX) con **rollback automatico** in caso di verifica post-swap fallita.

use std::fs;
use std::path::Path;

use crate::net_http::extract_json_string;

/// Manifest firmato di una release Magma.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ReleaseManifest {
    pub version: String,
    pub channel: String,
    pub platform: String,
    pub artifact_name: String,
    pub sha256: String,
    pub url: String,
    pub signature: String,
}

impl ReleaseManifest {
    /// Messaggio canonico identico byte-per-byte a quello firmato/verificato in Node.js (EIP-191):
    /// `magma-release:v1|{version}|{channel}|{platform}|{artifact_name}|{sha256.to_lowercase()}|{url}`
    pub fn canonical_message(&self) -> String {
        format!(
            "magma-release:v1|{}|{}|{}|{}|{}|{}",
            self.version,
            self.channel,
            self.platform,
            self.artifact_name,
            self.sha256.to_lowercase(),
            self.url
        )
    }

    /// Verifica che `sha256` sia composto esattamente da 64 caratteri esadecimali ASCII.
    pub fn has_valid_sha256_hex(&self) -> bool {
        self.sha256.len() == 64 && self.sha256.bytes().all(|b| b.is_ascii_hexdigit())
    }

    /// Parsa un `ReleaseManifest` da un payload JSON compatto (pure `std`, zero serde).
    pub fn from_json(json: &str) -> Result<Self, String> {
        let version = extract_json_string(json, "version").ok_or("campo 'version' mancante")?;
        let channel = extract_json_string(json, "channel").unwrap_or_else(|| "pilot".to_string());
        let platform = extract_json_string(json, "platform").unwrap_or_default();
        let artifact_name = extract_json_string(json, "artifact_name").unwrap_or_default();
        let sha256 = extract_json_string(json, "sha256").unwrap_or_default();
        let url = extract_json_string(json, "url").unwrap_or_default();
        let signature = extract_json_string(json, "signature").unwrap_or_default();

        Ok(Self {
            version,
            channel,
            platform,
            artifact_name,
            sha256,
            url,
            signature,
        })
    }
}

/// Estrae la tripla SemVer `(major, minor, patch)` gestendo eventuale prefisso `v`/`V`
/// e suffissi pre-release/build (`-p2p`, `-pilot`, `-beta`, `+meta`).
pub fn parse_semver_core(ver: &str) -> Option<(u32, u32, u32)> {
    let trimmed = ver.trim();
    let without_v = trimmed
        .strip_prefix('v')
        .or_else(|| trimmed.strip_prefix('V'))
        .unwrap_or(trimmed);
    let core = without_v
        .split(['-', '+'])
        .next()
        .unwrap_or(without_v);
    let mut parts = core.split('.');
    let major = parts.next()?.parse::<u32>().ok()?;
    let minor = parts.next()?.parse::<u32>().ok()?;
    let patch = parts.next()?.parse::<u32>().ok()?;
    if parts.next().is_some() {
        return None;
    }
    Some((major, minor, patch))
}

fn has_prerelease_suffix(ver: &str) -> bool {
    let trimmed = ver.trim();
    let without_meta = trimmed.split('+').next().unwrap_or(trimmed);
    without_meta.contains('-')
}

/// Restituisce `true` se `candidate` è strettamente più recente di `current`
/// (impedisce downgrade e reinstallazioni ridondanti).
pub fn is_newer_version(current: &str, candidate: &str) -> bool {
    let (Some(curr_core), Some(cand_core)) =
        (parse_semver_core(current), parse_semver_core(candidate))
    else {
        return false;
    };

    if cand_core != curr_core {
        return cand_core > curr_core;
    }

    // A parità di core SemVer, una release stabile (senza `-...`) è più recente di una pre-release
    has_prerelease_suffix(current) && !has_prerelease_suffix(candidate)
}

/// Decisione deterministica dell'auto-updater dopo verifica crittografica e integrità.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum UpdateDecision {
    Disabled,
    UpToDate,
    ReadyToApply { target_version: String },
    Rejected { reason: String },
}

/// Valuta se applicare un aggiornamento a partire da `manifest` e dagli esiti delle verifiche.
pub fn evaluate_update_decision(
    current_version: &str,
    manifest: &ReleaseManifest,
    sig_verified: bool,
    sha256_verified: bool,
    updater_enabled: bool,
) -> UpdateDecision {
    if !updater_enabled {
        return UpdateDecision::Disabled;
    }
    if !manifest.has_valid_sha256_hex() {
        return UpdateDecision::Rejected {
            reason: "Invalid SHA-256 hex digest in manifest".to_string(),
        };
    }
    if !sha256_verified {
        return UpdateDecision::Rejected {
            reason: "Artifact SHA-256 verification failed".to_string(),
        };
    }
    if !sig_verified {
        return UpdateDecision::Rejected {
            reason: "Invalid or missing EIP-191 release signature".to_string(),
        };
    }
    if parse_semver_core(&manifest.version).is_none() {
        return UpdateDecision::Rejected {
            reason: "Invalid SemVer version in release manifest".to_string(),
        };
    }
    if !is_newer_version(current_version, &manifest.version) {
        return UpdateDecision::UpToDate;
    }

    UpdateDecision::ReadyToApply {
        target_version: manifest.version.clone(),
    }
}

/// Esegue uno swap atomico di file (`target` -> `backup`, `staged` -> `target`) con verifica post-swap
/// e **rollback automatico** (`backup` -> `target`) se `verify_post_swap` fallisce.
pub fn apply_atomic_file_swap<F>(
    target: &Path,
    staged: &Path,
    backup: &Path,
    verify_post_swap: F,
) -> Result<(), String>
where
    F: FnOnce(&Path) -> Result<(), String>,
{
    if !staged.exists() {
        return Err(format!(
            "Staged artifact non trovato: {}",
            staged.display()
        ));
    }

    if backup.exists() {
        fs::remove_file(backup).map_err(|e| {
            format!(
                "Impossibile pulire vecchio backup {}: {e}",
                backup.display()
            )
        })?;
    }

    let had_target = target.exists();
    if had_target {
        fs::rename(target, backup).map_err(|e| {
            format!(
                "Impossibile salvare backup {} -> {}: {e}",
                target.display(),
                backup.display()
            )
        })?;
    }

    if let Err(swap_err) = fs::rename(staged, target) {
        if had_target && backup.exists() {
            let _ = fs::rename(backup, target);
        }
        return Err(format!(
            "Swap atomico fallito {} -> {}: {swap_err}",
            staged.display(),
            target.display()
        ));
    }

    if let Err(verify_err) = verify_post_swap(target) {
        // Rollback atomico garantito: rimuove il target fallito e ripristina il backup originale
        let _ = fs::remove_file(target);
        if had_target {
            fs::rename(backup, target).map_err(|rb_err| {
                format!(
                    "Verifica post-swap fallita ({verify_err}) e rollback fallito: {rb_err}"
                )
            })?;
        }
        return Err(format!(
            "Post-swap verification failed (rolled back): {verify_err}"
        ));
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    const SAMPLE_SHA256: &str =
        "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

    fn sample_manifest(version: &str, sha256: &str) -> ReleaseManifest {
        ReleaseManifest {
            version: version.to_string(),
            channel: "pilot".to_string(),
            platform: "windows-x86_64".to_string(),
            artifact_name: "magma-worker-v0.4.0-pilot-windows-x86_64.zip".to_string(),
            sha256: sha256.to_string(),
            url: "https://releases.magma.crypto/pilot/v0.4.0-pilot/magma-worker.zip".to_string(),
            signature: "0xdeadbeef".to_string(),
        }
    }

    fn unique_temp_dir(tag: &str) -> std::path::PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let dir = std::env::temp_dir().join(format!(
            "magma_updater_{tag}_{}_{nanos}",
            std::process::id()
        ));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn canonical_message_matches_nodejs_release_format() {
        let manifest = ReleaseManifest {
            version: "v0.4.0-pilot".to_string(),
            channel: "pilot".to_string(),
            platform: "windows-x86_64".to_string(),
            artifact_name: "magma-worker-v0.4.0-pilot.zip".to_string(),
            sha256: SAMPLE_SHA256.to_uppercase(),
            url: "https://releases.magma.crypto/v0.4.0-pilot/magma-worker.zip".to_string(),
            signature: "0x1234".to_string(),
        };

        assert_eq!(
            manifest.canonical_message(),
            format!(
                "magma-release:v1|v0.4.0-pilot|pilot|windows-x86_64|magma-worker-v0.4.0-pilot.zip|{SAMPLE_SHA256}|https://releases.magma.crypto/v0.4.0-pilot/magma-worker.zip"
            )
        );
        assert!(manifest.has_valid_sha256_hex());
    }

    #[test]
    fn semver_comparison_upgrades_and_blocks_downgrade() {
        assert_eq!(parse_semver_core("v0.3.0-p2p"), Some((0, 3, 0)));
        assert_eq!(parse_semver_core("v0.4.0-pilot"), Some((0, 4, 0)));
        assert_eq!(parse_semver_core("0.4.1-beta"), Some((0, 4, 1)));
        assert_eq!(parse_semver_core("invalid"), None);

        assert!(is_newer_version("v0.3.0-p2p", "v0.4.0-pilot"));
        assert!(!is_newer_version("v0.4.0-pilot", "v0.3.0-p2p"));
        assert!(!is_newer_version("v0.4.0-pilot", "v0.4.0-pilot"));
        assert!(is_newer_version("v0.4.0-beta", "v0.4.0"));
        assert!(!is_newer_version("v0.4.0", "v0.4.0-beta"));
    }

    #[test]
    fn evaluates_update_decisions_for_disabled_rejected_uptodate_and_ready() {
        let manifest = sample_manifest("v0.4.0-pilot", SAMPLE_SHA256);

        // 1. Disabilitato via feature flag -> Disabled
        assert_eq!(
            evaluate_update_decision("v0.3.0-p2p", &manifest, true, true, false),
            UpdateDecision::Disabled
        );

        // 2. Firma EIP-191 invalida -> Rejected
        assert!(matches!(
            evaluate_update_decision("v0.3.0-p2p", &manifest, false, true, true),
            UpdateDecision::Rejected { .. }
        ));

        // 3. SHA-256 hex malformato o digest non verificato -> Rejected
        let bad_sha = sample_manifest("v0.4.0-pilot", "not-a-valid-sha256");
        assert!(matches!(
            evaluate_update_decision("v0.3.0-p2p", &bad_sha, true, true, true),
            UpdateDecision::Rejected { .. }
        ));
        assert!(matches!(
            evaluate_update_decision("v0.3.0-p2p", &manifest, true, false, true),
            UpdateDecision::Rejected { .. }
        ));

        // 4. Versione già aggiornata o downgrade -> UpToDate
        assert_eq!(
            evaluate_update_decision("v0.4.0-pilot", &manifest, true, true, true),
            UpdateDecision::UpToDate
        );
        assert_eq!(
            evaluate_update_decision("v0.5.0", &manifest, true, true, true),
            UpdateDecision::UpToDate
        );

        // 5. Tutto valido + versione più recente -> ReadyToApply
        assert_eq!(
            evaluate_update_decision("v0.3.0-p2p", &manifest, true, true, true),
            UpdateDecision::ReadyToApply {
                target_version: "v0.4.0-pilot".to_string()
            }
        );
    }

    #[test]
    fn atomic_file_swap_succeeds_and_keeps_backup() {
        let dir = unique_temp_dir("swap_ok");
        let target = dir.join("magma-worker.bin");
        let staged = dir.join("magma-worker.staged");
        let backup = dir.join("magma-worker.bak");

        fs::write(&target, b"OLD_BINARY_v0.3.0").unwrap();
        fs::write(&staged, b"NEW_BINARY_v0.4.0").unwrap();

        let res = apply_atomic_file_swap(&target, &staged, &backup, |path| {
            let content = fs::read(path).map_err(|e| e.to_string())?;
            if content == b"NEW_BINARY_v0.4.0" {
                Ok(())
            } else {
                Err("unexpected content".to_string())
            }
        });

        assert!(res.is_ok());
        assert_eq!(fs::read(&target).unwrap(), b"NEW_BINARY_v0.4.0");
        assert_eq!(fs::read(&backup).unwrap(), b"OLD_BINARY_v0.3.0");
        assert!(!staged.exists());

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn atomic_file_swap_rolls_back_on_failed_post_swap_verification() {
        let dir = unique_temp_dir("swap_rollback");
        let target = dir.join("magma-worker.bin");
        let staged = dir.join("magma-worker.staged");
        let backup = dir.join("magma-worker.bak");

        fs::write(&target, b"ORIGINAL_STABLE_v0.3.0").unwrap();
        fs::write(&staged, b"CORRUPTED_BINARY_v0.4.0").unwrap();

        let res = apply_atomic_file_swap(&target, &staged, &backup, |_path| {
            Err("health check failed after swap".to_string())
        });

        assert!(res.is_err());
        assert!(res.unwrap_err().contains("rolled back"));
        assert_eq!(fs::read(&target).unwrap(), b"ORIGINAL_STABLE_v0.3.0");
        assert!(!backup.exists());

        let _ = fs::remove_dir_all(&dir);
    }
}
