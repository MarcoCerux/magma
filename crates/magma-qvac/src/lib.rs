//! `magma-qvac`: astrazione `ComputeBackend` e client HTTP in puro Rust verso il runtime locale Tether QVAC.

use std::fmt;
use std::time::Instant;

use magma_core::net_http::{http_get, http_post_json, json_escape};

#[derive(Debug, Clone)]
pub struct ChatReply {
    pub content: String,
    pub prompt_tokens: u64,
    pub completion_tokens: u64,
    pub total_tokens: u64,
    pub elapsed_ms: u64,
    pub model: String,
}

#[derive(Debug, Clone)]
pub enum QvacError {
    Unavailable(String),
    ProtocolError(String),
}

impl fmt::Display for QvacError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            QvacError::Unavailable(msg) => write!(f, "Runtime QVAC non raggiungibile: {msg}"),
            QvacError::ProtocolError(msg) => write!(f, "Risposta QVAC non valida: {msg}"),
        }
    }
}

impl std::error::Error for QvacError {}

/// Interfaccia astratta per qualsiasi motore di inferenza AI (QVAC HTTP, FFI, ecc.).
pub trait ComputeBackend {
    fn health_check(&self) -> Result<String, QvacError>;
    fn chat(&self, system_prompt: &str, user_prompt: &str) -> Result<ChatReply, QvacError>;
}

/// Client HTTP puro Rust (`TcpStream`) verso il server locale Magma-QVAC (`POST /chat`, `GET /health`).
#[derive(Debug, Clone)]
pub struct QvacHttpBackend {
    pub base_url: String,
}

impl QvacHttpBackend {
    pub fn new(base_url: impl Into<String>) -> Self {
        Self {
            base_url: base_url.into().trim_end_matches('/').to_string(),
        }
    }
}

impl ComputeBackend for QvacHttpBackend {
    fn health_check(&self) -> Result<String, QvacError> {
        let url = format!("{}/health", self.base_url);
        let resp = http_get(&url).map_err(QvacError::Unavailable)?;
        if resp.status_code != 200 {
            return Err(QvacError::Unavailable(format!(
                "HTTP {}: {}",
                resp.status_code, resp.body
            )));
        }
        Ok(resp.body.trim().to_string())
    }

    fn chat(&self, system_prompt: &str, user_prompt: &str) -> Result<ChatReply, QvacError> {
        let url = format!("{}/chat", self.base_url);
        let payload = format!(
            "{{\"system\":\"{}\",\"prompt\":\"{}\"}}",
            json_escape(system_prompt),
            json_escape(user_prompt)
        );

        let start = Instant::now();
        let resp = http_post_json(&url, &payload).map_err(QvacError::Unavailable)?;
        let elapsed_ms = start.elapsed().as_millis() as u64;

        if resp.status_code != 200 {
            return Err(QvacError::ProtocolError(format!(
                "HTTP {}: {}",
                resp.status_code, resp.body
            )));
        }
        parse_sidecar_response(&resp.body, elapsed_ms)
    }
}

pub fn parse_sidecar_response(body: &str, elapsed_ms: u64) -> Result<ChatReply, QvacError> {
    let (header, content) = body
        .split_once("---CONTENT---\n")
        .or_else(|| body.split_once("---CONTENT---\r\n"))
        .ok_or_else(|| QvacError::ProtocolError(format!("Risposta inattesa: {body}")))?;

    let mut model = String::from("qvac-local");
    let mut prompt_tokens = 0u64;
    let mut completion_tokens = 0u64;
    let mut total_tokens = 0u64;

    for line in header.lines() {
        if let Some(v) = line.strip_prefix("MODEL:") {
            model = v.trim().to_string();
        } else if let Some(v) = line.strip_prefix("PROMPT_TOKENS:") {
            prompt_tokens = v.trim().parse().unwrap_or(0);
        } else if let Some(v) = line.strip_prefix("COMPLETION_TOKENS:") {
            completion_tokens = v.trim().parse().unwrap_or(0);
        } else if let Some(v) = line.strip_prefix("TOTAL_TOKENS:") {
            total_tokens = v.trim().parse().unwrap_or(0);
        }
    }

    if total_tokens == 0 {
        total_tokens = prompt_tokens + completion_tokens;
    }

    Ok(ChatReply {
        content: content.trim().to_string(),
        prompt_tokens,
        completion_tokens,
        total_tokens,
        elapsed_ms,
        model,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_clean_sidecar_reply() {
        let raw = "MODEL: Llama-3.2-1B-Q4_0\nPROMPT_TOKENS: 18\nCOMPLETION_TOKENS: 42\nTOTAL_TOKENS: 60\n---CONTENT---\nCiao da QVAC locale!\n";
        let reply = parse_sidecar_response(raw, 350).unwrap();
        assert_eq!(reply.model, "Llama-3.2-1B-Q4_0");
        assert_eq!(reply.total_tokens, 60);
        assert_eq!(reply.content, "Ciao da QVAC locale!");
    }
}
