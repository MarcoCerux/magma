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

/// Client HTTP puro Rust (`TcpStream`, 0 dipendenze) verso **Tether QVAC Grid** (C++ H100/B300,
/// API OpenAI-compatibile `GET /v1/models` + `POST /v1/chat/completions`) — KZ-027.
#[derive(Debug, Clone)]
pub struct QvacGridBackend {
    pub base_url: String,
    pub model: String,
}

impl QvacGridBackend {
    pub fn new(base_url: impl Into<String>, model: impl Into<String>) -> Self {
        Self {
            base_url: base_url.into().trim_end_matches('/').to_string(),
            model: model.into(),
        }
    }
}

impl ComputeBackend for QvacGridBackend {
    fn health_check(&self) -> Result<String, QvacError> {
        let url = format!("{}/v1/models", self.base_url);
        let resp = http_get(&url).map_err(QvacError::Unavailable)?;
        if resp.status_code != 200 {
            return Err(QvacError::Unavailable(format!(
                "QVAC Grid HTTP {}: {}",
                resp.status_code, resp.body
            )));
        }
        Ok(resp.body.trim().to_string())
    }

    fn chat(&self, system_prompt: &str, user_prompt: &str) -> Result<ChatReply, QvacError> {
        let url = format!("{}/v1/chat/completions", self.base_url);
        let payload = format!(
            "{{\"model\":\"{}\",\"stream\":false,\"messages\":[{{\"role\":\"system\",\"content\":\"{}\"}},{{\"role\":\"user\",\"content\":\"{}\"}}]}}",
            json_escape(&self.model),
            json_escape(system_prompt),
            json_escape(user_prompt)
        );
        let start = Instant::now();
        let resp = http_post_json(&url, &payload).map_err(QvacError::Unavailable)?;
        let elapsed_ms = start.elapsed().as_millis() as u64;
        if resp.status_code != 200 {
            return Err(QvacError::ProtocolError(format!(
                "QVAC Grid HTTP {}: {}",
                resp.status_code, resp.body
            )));
        }
        parse_openai_grid_response(&resp.body, &self.model, elapsed_ms)
    }
}

fn extract_json_string_field(json: &str, key: &str) -> Option<String> {
    let needle = format!("\"{key}\"");
    let start_key = json.find(&needle)?;
    let after_key = &json[start_key + needle.len()..];
    let colon = after_key.find(':')?;
    let rest = after_key[colon + 1..].trim_start();
    if !rest.starts_with('"') {
        return None;
    }
    let mut out = String::new();
    let mut chars = rest[1..].chars();
    while let Some(c) = chars.next() {
        match c {
            '\\' => match chars.next()? {
                'n' => out.push('\n'),
                'r' => out.push('\r'),
                't' => out.push('\t'),
                '"' => out.push('"'),
                '\\' => out.push('\\'),
                other => out.push(other),
            },
            '"' => return Some(out),
            other => out.push(other),
        }
    }
    None
}

fn extract_json_u64_field(json: &str, key: &str) -> Option<u64> {
    let needle = format!("\"{key}\"");
    let start_key = json.find(&needle)?;
    let after_key = &json[start_key + needle.len()..];
    let colon = after_key.find(':')?;
    let rest = after_key[colon + 1..].trim_start();
    let digits: String = rest.chars().take_while(|c| c.is_ascii_digit()).collect();
    if digits.is_empty() {
        None
    } else {
        digits.parse().ok()
    }
}

pub fn parse_openai_grid_response(
    body: &str,
    fallback_model: &str,
    elapsed_ms: u64,
) -> Result<ChatReply, QvacError> {
    let content = extract_json_string_field(body, "content")
        .ok_or_else(|| QvacError::ProtocolError(format!("Campo content mancante da QVAC Grid: {body}")))?;
    let model = extract_json_string_field(body, "model").unwrap_or_else(|| fallback_model.to_string());
    let prompt_tokens = extract_json_u64_field(body, "prompt_tokens").unwrap_or(0);
    let completion_tokens = extract_json_u64_field(body, "completion_tokens").unwrap_or(0);
    let total_tokens = extract_json_u64_field(body, "total_tokens")
        .unwrap_or(prompt_tokens.saturating_add(completion_tokens));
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

    #[test]
    fn parses_tether_qvac_grid_openai_response() {
        let raw = r#"{"id":"cmpl-1","model":"GEMMA4_31B_MULTIMODAL_Q4_K_M","choices":[{"index":0,"message":{"role":"assistant","content":"Hello from \"QVAC Grid\"\nH100!"},"finish_reason":"stop"}],"usage":{"prompt_tokens":24,"completion_tokens":19,"total_tokens":43}}"#;
        let reply = parse_openai_grid_response(raw, "fallback", 120).unwrap();
        assert_eq!(reply.model, "GEMMA4_31B_MULTIMODAL_Q4_K_M");
        assert_eq!(reply.prompt_tokens, 24);
        assert_eq!(reply.completion_tokens, 19);
        assert_eq!(reply.total_tokens, 43);
        assert_eq!(reply.content, "Hello from \"QVAC Grid\"\nH100!");
    }
}
