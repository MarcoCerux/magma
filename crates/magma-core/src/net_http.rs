//! Minimal HTTP/1.1 client & JSON helpers in puro Rust (`std::net::TcpStream`).
//!
//! Zero dipendenze esterne, nessuna interferenza di proxy locali su `127.0.0.1`,
//! e compilazione istantanea per tutta l'architettura distribuita di Magma.

use std::collections::HashMap;
use std::io::{Read, Write};
use std::net::TcpStream;
use std::time::Duration;

#[derive(Debug, Clone)]
pub struct HttpResponse {
    pub status_code: u16,
    pub body: String,
}

pub fn http_get(url: &str) -> Result<HttpResponse, String> {
    http_request("GET", url, None, "application/json")
}

pub fn http_post_json(url: &str, json_body: &str) -> Result<HttpResponse, String> {
    http_request("POST", url, Some(json_body), "application/json")
}

fn http_request(
    method: &str,
    url: &str,
    body: Option<&str>,
    content_type: &str,
) -> Result<HttpResponse, String> {
    let stripped = url
        .strip_prefix("http://")
        .ok_or_else(|| format!("URL non supportato (atteso http://...): {url}"))?;
    let (host_port, path) = match stripped.split_once('/') {
        Some((hp, p)) => (hp, format!("/{p}")),
        None => (stripped, "/".to_string()),
    };

    let mut stream = TcpStream::connect(host_port)
        .map_err(|e| format!("Connessione fallita a {host_port}: {e}"))?;
    let _ = stream.set_read_timeout(Some(Duration::from_secs(120)));
    let _ = stream.set_write_timeout(Some(Duration::from_secs(15)));

    let payload = body.unwrap_or("");
    let request = if body.is_some() {
        format!(
            "{method} {path} HTTP/1.1\r\nHost: {host_port}\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{payload}",
            payload.len()
        )
    } else {
        format!(
            "{method} {path} HTTP/1.1\r\nHost: {host_port}\r\nConnection: close\r\n\r\n"
        )
    };

    stream
        .write_all(request.as_bytes())
        .map_err(|e| format!("Errore scrittura HTTP verso {host_port}: {e}"))?;

    let mut raw = Vec::new();
    stream
        .read_to_end(&mut raw)
        .map_err(|e| format!("Errore lettura risposta HTTP da {host_port}: {e}"))?;
    let text = String::from_utf8_lossy(&raw);

    let (head, resp_body) = text
        .split_once("\r\n\r\n")
        .or_else(|| text.split_once("\n\n"))
        .ok_or_else(|| format!("Risposta HTTP malformata da {host_port}"))?;

    let status_code = head
        .lines()
        .next()
        .and_then(|line| line.split_whitespace().nth(1))
        .and_then(|code| code.parse::<u16>().ok())
        .unwrap_or(500);

    Ok(HttpResponse {
        status_code,
        body: resp_body.to_string(),
    })
}

/// Metadati completi di una richiesta HTTP/1.1 in ingresso, incluso l'IP remoto reale del socket.
#[derive(Debug, Clone, Default)]
pub struct HttpRequestMeta {
    pub method: String,
    pub path: String,
    pub body: String,
    pub remote_ip: String,
    pub headers: HashMap<String, String>,
}

/// Legge una richiesta HTTP completa dal socket includendo `remote_ip` (da `peer_addr`) e header.
pub fn read_http_request_with_meta(stream: &mut TcpStream) -> Result<HttpRequestMeta, String> {
    let _ = stream.set_read_timeout(Some(Duration::from_secs(10)));
    let remote_ip = stream
        .peer_addr()
        .map(|addr| addr.ip().to_string())
        .unwrap_or_else(|_| "unknown".to_string());

    let mut data = Vec::new();
    let mut chunk = [0u8; 4096];
    let mut header_end: Option<usize> = None;
    let mut content_length: usize = 0;

    loop {
        let n = stream.read(&mut chunk).map_err(|e| e.to_string())?;
        if n == 0 {
            break;
        }
        data.extend_from_slice(&chunk[..n]);

        if header_end.is_none() {
            if let Some(pos) = find_header_end(&data) {
                header_end = Some(pos);
                let head_str = String::from_utf8_lossy(&data[..pos]);
                for line in head_str.lines() {
                    if let Some((k, v)) = line.split_once(':') {
                        if k.trim().eq_ignore_ascii_case("content-length") {
                            content_length = v.trim().parse().unwrap_or(0);
                        }
                    }
                }
            }
        }

        if let Some(pos) = header_end {
            if data.len() >= pos + content_length {
                break;
            }
        }
    }

    let pos = header_end.ok_or_else(|| "Header HTTP incompleto".to_string())?;
    let head = String::from_utf8_lossy(&data[..pos]);
    let body = String::from_utf8_lossy(&data[pos..]).trim().to_string();

    let mut lines = head.lines();
    let first_line = lines.next().unwrap_or("");
    let mut parts = first_line.split_whitespace();
    let method = parts.next().unwrap_or("").to_string();
    let path = parts.next().unwrap_or("").to_string();

    let mut headers = HashMap::new();
    for line in lines {
        if let Some((k, v)) = line.split_once(':') {
            headers.insert(k.trim().to_ascii_lowercase(), v.trim().to_string());
        }
    }

    Ok(HttpRequestMeta {
        method,
        path,
        body,
        remote_ip,
        headers,
    })
}

/// Legge una richiesta HTTP completa dal socket (gestendo correttamente `Content-Length`).
pub fn read_http_request(stream: &mut TcpStream) -> Result<(String, String, String), String> {
    let meta = read_http_request_with_meta(stream)?;
    Ok((meta.method, meta.path, meta.body))
}

pub fn write_http_json(stream: &mut TcpStream, status: &str, json_body: &str) {
    write_http_json_with_headers(stream, status, &[], json_body);
}

pub fn write_http_json_with_headers(
    stream: &mut TcpStream,
    status: &str,
    extra_headers: &[(&str, &str)],
    json_body: &str,
) {
    let mut extra = String::new();
    for (k, v) in extra_headers {
        extra.push_str(k);
        extra.push_str(": ");
        extra.push_str(v);
        extra.push_str("\r\n");
    }
    let resp = format!(
        "HTTP/1.1 {status}\r\nContent-Type: application/json; charset=utf-8\r\n{extra}Content-Length: {}\r\nConnection: close\r\n\r\n{json_body}",
        json_body.len()
    );
    let _ = stream.write_all(resp.as_bytes());
}

fn find_header_end(buf: &[u8]) -> Option<usize> {
    buf.windows(4)
        .position(|w| w == b"\r\n\r\n")
        .map(|i| i + 4)
        .or_else(|| buf.windows(2).position(|w| w == b"\n\n").map(|i| i + 2))
}

pub fn json_escape(input: &str) -> String {
    let mut out = String::with_capacity(input.len() + 16);
    for ch in input.chars() {
        match ch {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            c if (c as u32) < 0x20 => {}
            c => out.push(c),
        }
    }
    out
}

pub fn json_unescape(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut chars = input.chars();
    while let Some(c) = chars.next() {
        if c == '\\' {
            match chars.next() {
                Some('n') => out.push('\n'),
                Some('r') => out.push('\r'),
                Some('t') => out.push('\t'),
                Some('"') => out.push('"'),
                Some('\\') => out.push('\\'),
                Some(other) => out.push(other),
                None => break,
            }
        } else {
            out.push(c);
        }
    }
    out
}

pub fn extract_json_string(json: &str, key: &str) -> Option<String> {
    let needle = format!("\"{key}\":");
    let mut search_from = 0;
    while let Some(pos) = json[search_from..].find(&needle) {
        let after_colon = search_from + pos + needle.len();
        let rest = &json[after_colon..];
        let trimmed_offset = rest.len() - rest.trim_start().len();
        let value_start = after_colon + trimmed_offset;
        let bytes = json.as_bytes();
        if bytes.get(value_start) == Some(&b'"') {
            let start = value_start + 1;
            let mut i = start;
            while i < bytes.len() {
                if bytes[i] == b'\\' {
                    i += 2;
                    continue;
                }
                if bytes[i] == b'"' {
                    return Some(json_unescape(&json[start..i]));
                }
                i += 1;
            }
            return None;
        }
        search_from = after_colon;
    }
    None
}

pub fn extract_json_f64(json: &str, key: &str) -> Option<f64> {
    let needle = format!("\"{key}\":");
    let start = json.find(&needle)? + needle.len();
    let rest = json[start..].trim_start();
    let end = rest
        .find(|c: char| !c.is_ascii_digit() && c != '.' && c != '-')
        .unwrap_or(rest.len());
    rest[..end].parse::<f64>().ok()
}

pub fn extract_json_u64(json: &str, key: &str) -> Option<u64> {
    extract_json_f64(json, key).map(|v| v.max(0.0) as u64)
}

pub fn extract_json_bool(json: &str, key: &str) -> Option<bool> {
    let needle = format!("\"{key}\":");
    let start = json.find(&needle)? + needle.len();
    let rest = json[start..].trim_start();
    if rest.starts_with("true") {
        Some(true)
    } else if rest.starts_with("false") {
        Some(false)
    } else {
        None
    }
}

pub fn extract_json_string_array(json: &str, key: &str) -> Vec<String> {
    let needle = format!("\"{key}\":");
    let Some(start) = json.find(&needle) else {
        return Vec::new();
    };
    let rest = json[start + needle.len()..].trim_start();
    let Some(after_bracket) = rest.strip_prefix('[') else {
        return Vec::new();
    };
    let Some(end) = after_bracket.find(']') else {
        return Vec::new();
    };
    after_bracket[..end]
        .split(',')
        .map(|s| s.trim().trim_matches('"').to_string())
        .filter(|s| !s.is_empty())
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn json_roundtrip_handles_quotes_and_newlines() {
        let original = "Riga 1 \"citata\"\nRiga 2 \\ slash";
        let payload = format!("{{\"content\":\"{}\",\"tokens\":123}}", json_escape(original));
        assert_eq!(extract_json_string(&payload, "content").unwrap(), original);
        assert_eq!(extract_json_u64(&payload, "tokens").unwrap(), 123);
    }
}
