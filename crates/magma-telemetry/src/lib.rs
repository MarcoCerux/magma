//! `magma-telemetry`: lettura live di GPU, VRAM, temperatura e alimentazione per il Pre-Flight Guard.
//!
//! Usa `nvidia-smi` (presente sui sistemi con driver NVIDIA) senza dipendenze C esterne,
//! così il crate compila rapidamente ovunque e restituisce errori tipizzati chiari.

use std::fmt;
use std::process::Command;

use magma_core::policy::HardwareSnapshot;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum TelemetryError {
    CommandFailed(String),
    ParseError(String),
}

impl fmt::Display for TelemetryError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            TelemetryError::CommandFailed(msg) => write!(f, "Comando telemetria fallito: {msg}"),
            TelemetryError::ParseError(msg) => write!(f, "Parsing telemetria fallito: {msg}"),
        }
    }
}

impl std::error::Error for TelemetryError {}

/// Legge uno snapshot live della GPU NVIDIA locale tramite `nvidia-smi`.
pub fn read_nvidia_snapshot(local_throughput_units_per_sec: f64) -> Result<HardwareSnapshot, TelemetryError> {
    let output = Command::new("nvidia-smi")
        .args([
            "--query-gpu=name,memory.total,memory.free,temperature.gpu,utilization.gpu",
            "--format=csv,noheader,nounits",
        ])
        .output()
        .map_err(|e| TelemetryError::CommandFailed(e.to_string()))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(TelemetryError::CommandFailed(stderr.trim().to_string()));
    }

    let stdout = String::from_utf8_lossy(&output.stdout);
    let first_line = stdout
        .lines()
        .find(|line| !line.trim().is_empty())
        .ok_or_else(|| TelemetryError::ParseError("Output nvidia-smi vuoto".into()))?;

    let on_ac_power = detect_ac_power().unwrap_or(true);
    parse_nvidia_csv_line(first_line, on_ac_power, local_throughput_units_per_sec)
}

/// Parsa una riga CSV di `nvidia-smi` (separata per renderla testabile con unit test puri).
pub fn parse_nvidia_csv_line(
    line: &str,
    on_ac_power: bool,
    local_throughput_units_per_sec: f64,
) -> Result<HardwareSnapshot, TelemetryError> {
    let parts: Vec<&str> = line.split(',').map(str::trim).collect();
    if parts.len() < 5 {
        return Err(TelemetryError::ParseError(format!(
            "Attesi 5 campi CSV, trovati {}: '{line}'",
            parts.len()
        )));
    }

    let gpu_name = parts[0].to_string();
    let vram_total_mib = parts[1]
        .parse::<u64>()
        .map_err(|_| TelemetryError::ParseError(format!("VRAM totale non valida: {}", parts[1])))?;
    let vram_free_mib = parts[2]
        .parse::<u64>()
        .map_err(|_| TelemetryError::ParseError(format!("VRAM libera non valida: {}", parts[2])))?;
    let gpu_temp_celsius = parts[3]
        .parse::<u32>()
        .map_err(|_| TelemetryError::ParseError(format!("Temperatura non valida: {}", parts[3])))?;
    let gpu_utilization_pct = parts[4]
        .parse::<u32>()
        .map_err(|_| TelemetryError::ParseError(format!("Utilizzo GPU non valido: {}", parts[4])))?;

    Ok(HardwareSnapshot {
        gpu_name,
        vram_total_mib,
        vram_free_mib,
        gpu_temp_celsius,
        gpu_utilization_pct,
        on_ac_power,
        local_throughput_units_per_sec,
    })
}

/// Rileva se il PC Windows è collegato alla rete elettrica (AC) oppure a batteria.
/// Su PC desktop senza batteria restituisce `Ok(true)`.
#[cfg(target_os = "windows")]
pub fn detect_ac_power() -> Result<bool, TelemetryError> {
    let output = Command::new("powershell")
        .args([
            "-NoProfile",
            "-Command",
            "$b = Get-CimInstance -ClassName Win32_Battery -ErrorAction SilentlyContinue; if (-not $b) { 'AC' } elseif ($b.BatteryStatus -eq 2) { 'AC' } else { 'BATTERY' }",
        ])
        .output()
        .map_err(|e| TelemetryError::CommandFailed(e.to_string()))?;

    let status = String::from_utf8_lossy(&output.stdout).trim().to_string();
    Ok(status != "BATTERY")
}

#[cfg(not(target_os = "windows"))]
pub fn detect_ac_power() -> Result<bool, TelemetryError> {
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_real_rtx3070_csv_output() {
        let sample = "NVIDIA GeForce RTX 3070 Laptop GPU, 8192, 7420, 58, 12";
        let snap = parse_nvidia_csv_line(sample, true, 52.0).unwrap();
        assert_eq!(snap.gpu_name, "NVIDIA GeForce RTX 3070 Laptop GPU");
        assert_eq!(snap.vram_total_mib, 8192);
        assert_eq!(snap.vram_free_mib, 7420);
        assert_eq!(snap.gpu_temp_celsius, 58);
        assert_eq!(snap.gpu_utilization_pct, 12);
        assert!(snap.on_ac_power);
    }
}
