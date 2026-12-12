use crate::api::percent_decode;
use crate::storage;
use serde::{Deserialize, Serialize};
use serde_yaml::{Mapping, Value};
use std::fs;
use std::path::PathBuf;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CustomNodeMeta {
    pub id: String,
    pub name: String,
    pub proxy_type: String,
    pub server: String,
    pub port: u16,
    pub enabled: bool,
    pub config: serde_json::Value, // Clash proxy mapping serialized as JSON
    pub created_at: u64,
}

fn custom_nodes_path() -> PathBuf {
    storage::data_dir().join("custom_nodes.json")
}

pub fn load_nodes() -> Vec<CustomNodeMeta> {
    fs::read_to_string(custom_nodes_path())
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

pub fn save_nodes(list: &[CustomNodeMeta]) -> Result<(), String> {
    let raw = serde_json::to_string_pretty(list).map_err(|e| e.to_string())?;
    fs::write(custom_nodes_path(), raw).map_err(|e| e.to_string())
}

pub fn to_yaml_value(node: &CustomNodeMeta) -> Option<Value> {
    serde_yaml::to_value(&node.config).ok()
}

fn decode_b64_loose(input: &str) -> Option<String> {
    let cleaned: Vec<u8> = input
        .bytes()
        .filter(|b| !b.is_ascii_whitespace())
        .collect();
    let val = |b: u8| -> Option<u8> {
        match b {
            b'A'..=b'Z' => Some(b - b'A'),
            b'a'..=b'z' => Some(b - b'a' + 26),
            b'0'..=b'9' => Some(b - b'0' + 52),
            b'+' | b'-' => Some(62),
            b'/' | b'_' => Some(63),
            _ => None,
        }
    };
    let mut out = Vec::with_capacity(cleaned.len() * 3 / 4);
    let mut i = 0;
    while i < cleaned.len() {
        let a = val(cleaned[i])?;
        let b = if i + 1 < cleaned.len() { val(cleaned[i + 1])? } else { break };
        out.push((a << 2) | (b >> 4));
        if i + 2 < cleaned.len() && cleaned[i + 2] != b'=' {
            let c = val(cleaned[i + 2])?;
            out.push((b << 4) | (c >> 2));
            if i + 3 < cleaned.len() && cleaned[i + 3] != b'=' {
                let d = val(cleaned[i + 3])?;
                out.push((c << 6) | d);
            }
        }
        i += 4;
    }
    String::from_utf8(out).ok()
}

fn parse_query_params(query: &str) -> std::collections::HashMap<String, String> {
    let mut map = std::collections::HashMap::new();
    for pair in query.split('&') {
        if pair.is_empty() {
            continue;
        }
        let mut kv = pair.splitn(2, '=');
        let k = kv.next().unwrap_or("").trim().to_ascii_lowercase();
        let v = percent_decode(kv.next().unwrap_or("").trim());
        if !k.is_empty() {
            map.insert(k, v);
        }
    }
    map
}

fn split_host_port(hostport: &str) -> Result<(String, u16), String> {
    let hp = hostport.trim().trim_end_matches('/');
    if let Some(rest) = hp.strip_prefix('[') {
        let idx = rest.find("]:").ok_or("无效的 IPv6 地址格式")?;
        let host = rest[..idx].to_string();
        let port = rest[idx + 2..]
            .parse::<u16>()
            .map_err(|_| "无效的端口号")?;
        Ok((host, port))
    } else {
        let idx = hp.rfind(':').ok_or("缺少端口号")?;
        let host = hp[..idx].to_string();
        let port = hp[idx + 1..]
            .parse::<u16>()
            .map_err(|_| "无效的端口号")?;
        if host.is_empty() {
            return Err("服务器地址为空".into());
        }
        Ok((host, port))
    }
}

fn split_fragment_and_query(s: &str) -> (&str, &str, Option<String>) {
    let (before_frag, frag) = match s.split_once('#') {
        Some((a, b)) => (a, Some(percent_decode(b.trim()))),
        None => (s, None),
    };
    let (main_part, query) = match before_frag.split_once('?') {
        Some((a, b)) => (a, b),
        None => (before_frag, ""),
    };
    (main_part, query, frag.filter(|f| !f.is_empty()))
}

pub fn parse_proxy_uri(line: &str) -> Result<CustomNodeMeta, String> {
    use serde_json::json;
    let trimmed = line.trim();
    if trimmed.is_empty() {
        return Err("节点链接为空".into());
    }

    let now = storage::now_secs();
    let id = storage::generate_id("node");

    if let Some(rest) = trimmed.strip_prefix("ss://") {
        let (main_part, _query, frag) = split_fragment_and_query(rest);
        let (cipher, password, server, port) = if let Some((userinfo, hostport)) = main_part.split_once('@') {
            let decoded_user = if userinfo.contains(':') {
                percent_decode(userinfo)
            } else {
                decode_b64_loose(userinfo).unwrap_or_else(|| percent_decode(userinfo))
            };
            let (c, p) = decoded_user
                .split_once(':')
                .ok_or("Shadowsocks 链接缺少加密方式或密码")?;
            let (h, pt) = split_host_port(hostport)?;
            (c.to_string(), p.to_string(), h, pt)
        } else {
            let decoded = decode_b64_loose(main_part).ok_or("Shadowsocks Base64 解码失败")?;
            let (userinfo, hostport) = decoded
                .rsplit_once('@')
                .ok_or("Shadowsocks 链接缺少 @ 分隔符")?;
            let (c, p) = userinfo
                .split_once(':')
                .ok_or("Shadowsocks 链接缺少加密方式或密码")?;
            let (h, pt) = split_host_port(hostport)?;
            (c.to_string(), p.to_string(), h, pt)
        };
        let name = frag.unwrap_or_else(|| format!("SS-{server}:{port}"));
        let cfg = json!({
            "name": name,
            "type": "ss",
            "server": server,
            "port": port,
            "cipher": cipher,
            "password": password,
            "udp": true,
        });
        return Ok(CustomNodeMeta {
            id,
            name,
            proxy_type: "Shadowsocks".into(),
            server,
            port,
            enabled: true,
            config: cfg,
            created_at: now,
        });
    }

    if let Some(rest) = trimmed.strip_prefix("trojan://") {
        let (main_part, query, frag) = split_fragment_and_query(rest);
        let (pw_raw, hostport) = main_part.split_once('@').ok_or("Trojan 链接缺少 @")?;
        let password = percent_decode(pw_raw);
        let (server, port) = split_host_port(hostport)?;
        let params = parse_query_params(query);
        let sni = params
            .get("sni")
            .or_else(|| params.get("peer"))
            .cloned()
            .unwrap_or_else(|| server.clone());
        let skip_cert = params
            .get("allowinsecure")
            .map(|v| v == "1" || v == "true")
            .unwrap_or(false);
        let name = frag.unwrap_or_else(|| format!("Trojan-{server}:{port}"));
        let cfg = json!({
            "name": name,
            "type": "trojan",
            "server": server,
            "port": port,
            "password": password,
            "sni": sni,
            "skip-cert-verify": skip_cert,
            "udp": true,
        });
        return Ok(CustomNodeMeta {
            id,
            name,
            proxy_type: "Trojan".into(),
            server,
            port,
            enabled: true,
            config: cfg,
            created_at: now,
        });
    }

    if let Some(rest) = trimmed
        .strip_prefix("hysteria2://")
        .or_else(|| trimmed.strip_prefix("hy2://"))
    {
        let (main_part, query, frag) = split_fragment_and_query(rest);
        let (pw_raw, hostport) = main_part.split_once('@').ok_or("Hysteria2 链接缺少 @")?;
        let password = percent_decode(pw_raw);
        let (server, port) = split_host_port(hostport)?;
        let params = parse_query_params(query);
        let sni = params.get("sni").cloned().unwrap_or_else(|| server.clone());
        let skip_cert = params
            .get("insecure")
            .map(|v| v == "1" || v == "true")
            .unwrap_or(false);
        let name = frag.unwrap_or_else(|| format!("HY2-{server}:{port}"));
        let mut cfg = json!({
            "name": name,
            "type": "hysteria2",
            "server": server,
            "port": port,
            "password": password,
            "sni": sni,
            "skip-cert-verify": skip_cert,
            "udp": true,
        });
        if let Some(obfs) = params.get("obfs") {
            cfg["obfs"] = json!(obfs);
        }
        if let Some(obfs_pw) = params.get("obfs-password") {
            cfg["obfs-password"] = json!(obfs_pw);
        }
        return Ok(CustomNodeMeta {
            id,
            name,
            proxy_type: "Hysteria2".into(),
            server,
            port,
            enabled: true,
            config: cfg,
            created_at: now,
        });
    }

    if let Some(rest) = trimmed.strip_prefix("vless://") {
        let (main_part, query, frag) = split_fragment_and_query(rest);
        let (uuid_raw, hostport) = main_part.split_once('@').ok_or("VLESS 链接缺少 @")?;
        let uuid = percent_decode(uuid_raw);
        let (server, port) = split_host_port(hostport)?;
        let params = parse_query_params(query);
        let security = params.get("security").cloned().unwrap_or_default();
        let tls = security == "tls" || security == "reality";
        let network = params.get("type").cloned().unwrap_or_else(|| "tcp".into());
        let sni = params.get("sni").cloned().unwrap_or_else(|| server.clone());
        let name = frag.unwrap_or_else(|| format!("VLESS-{server}:{port}"));
        let mut cfg = json!({
            "name": name,
            "type": "vless",
            "server": server,
            "port": port,
            "uuid": uuid,
            "tls": tls,
            "network": network,
            "servername": sni,
            "udp": true,
        });
        if let Some(flow) = params.get("flow").filter(|s| !s.is_empty()) {
            cfg["flow"] = json!(flow);
        }
        if let Some(fp) = params.get("fp").filter(|s| !s.is_empty()) {
            cfg["client-fingerprint"] = json!(fp);
        }
        if security == "reality" {
            let mut ropts = serde_json::Map::new();
            if let Some(pbk) = params.get("pbk") {
                ropts.insert("public-key".into(), json!(pbk));
            }
            if let Some(sid) = params.get("sid") {
                ropts.insert("short-id".into(), json!(sid));
            }
            cfg["reality-opts"] = serde_json::Value::Object(ropts);
        }
        if network == "ws" {
            let mut ws = serde_json::Map::new();
            if let Some(path) = params.get("path") {
                ws.insert("path".into(), json!(path));
            }
            if let Some(host) = params.get("host") {
                ws.insert("headers".into(), json!({ "Host": host }));
            }
            cfg["ws-opts"] = serde_json::Value::Object(ws);
        }
        return Ok(CustomNodeMeta {
            id,
            name,
            proxy_type: "VLESS".into(),
            server,
            port,
            enabled: true,
            config: cfg,
            created_at: now,
        });
    }

    if let Some(rest) = trimmed.strip_prefix("vmess://") {
        let decoded = decode_b64_loose(rest).ok_or("VMess Base64 解码失败")?;
        let v: serde_json::Value =
            serde_json::from_str(&decoded).map_err(|e| format!("VMess JSON 无效: {e}"))?;
        let server = v
            .get("add")
            .and_then(|x| x.as_str())
            .ok_or("VMess 缺少 add")?
            .to_string();
        let port = v
            .get("port")
            .and_then(|x| x.as_u64().or_else(|| x.as_str().and_then(|s| s.parse().ok())))
            .ok_or("VMess 缺少 port")? as u16;
        let uuid = v
            .get("id")
            .and_then(|x| x.as_str())
            .ok_or("VMess 缺少 id")?
            .to_string();
        let aid = v
            .get("aid")
            .and_then(|x| x.as_u64().or_else(|| x.as_str().and_then(|s| s.parse().ok())))
            .unwrap_or(0);
        let name = v
            .get("ps")
            .and_then(|x| x.as_str())
            .filter(|s| !s.trim().is_empty())
            .map(|s| s.trim().to_string())
            .unwrap_or_else(|| format!("VMess-{server}:{port}"));
        let tls = v.get("tls").and_then(|x| x.as_str()).unwrap_or("") == "tls";
        let net = v.get("net").and_then(|x| x.as_str()).unwrap_or("tcp");
        let mut cfg = json!({
            "name": name,
            "type": "vmess",
            "server": server,
            "port": port,
            "uuid": uuid,
            "alterId": aid,
            "cipher": "auto",
            "tls": tls,
            "network": net,
            "udp": true,
        });
        if net == "ws" {
            let mut ws = serde_json::Map::new();
            if let Some(p) = v.get("path").and_then(|x| x.as_str()) {
                ws.insert("path".into(), json!(p));
            }
            if let Some(h) = v.get("host").and_then(|x| x.as_str()).filter(|s| !s.is_empty()) {
                ws.insert("headers".into(), json!({ "Host": h }));
            }
            cfg["ws-opts"] = serde_json::Value::Object(ws);
        }
        return Ok(CustomNodeMeta {
            id,
            name,
            proxy_type: "VMess".into(),
            server,
            port,
            enabled: true,
            config: cfg,
            created_at: now,
        });
    }

    if let Some(rest) = trimmed
        .strip_prefix("socks5://")
        .or_else(|| trimmed.strip_prefix("http://"))
    {
        let is_socks = trimmed.starts_with("socks5://");
        let (main_part, _query, frag) = split_fragment_and_query(rest);
        let (user, pass, hostport) = if let Some((u, hp)) = main_part.split_once('@') {
            let (usr, pwd) = u.split_once(':').unwrap_or((u, ""));
            (Some(percent_decode(usr)), Some(percent_decode(pwd)), hp)
        } else {
            (None, None, main_part)
        };
        let (server, port) = split_host_port(hostport)?;
        let ptype = if is_socks { "socks5" } else { "http" };
        let label = if is_socks { "SOCKS5" } else { "HTTP" };
        let name = frag.unwrap_or_else(|| format!("{label}-{server}:{port}"));
        let mut cfg = json!({
            "name": name,
            "type": ptype,
            "server": server,
            "port": port,
            "udp": is_socks,
        });
        if let Some(u) = user.filter(|s| !s.is_empty()) {
            cfg["username"] = json!(u);
        }
        if let Some(p) = pass.filter(|s| !s.is_empty()) {
            cfg["password"] = json!(p);
        }
        return Ok(CustomNodeMeta {
            id,
            name,
            proxy_type: label.into(),
            server,
            port,
            enabled: true,
            config: cfg,
            created_at: now,
        });
    }

    // Fallback: single Clash YAML mapping snippet
    if let Ok(Value::Mapping(map)) = serde_yaml::from_str::<Value>(trimmed) {
        return from_yaml_mapping(map);
    }

    Err("暂不支持该节点链接格式（支持 ss://, trojan://, vless://, vmess://, hysteria2://, hy2://, socks5://, http:// 或单节点 YAML）".into())
}

fn from_yaml_mapping(map: Mapping) -> Result<CustomNodeMeta, String> {
    let name = map
        .get(Value::String("name".into()))
        .and_then(|v| v.as_str())
        .ok_or("YAML 节点缺少 name")?
        .to_string();
    let ptype = map
        .get(Value::String("type".into()))
        .and_then(|v| v.as_str())
        .ok_or("YAML 节点缺少 type")?
        .to_string();
    let server = map
        .get(Value::String("server".into()))
        .and_then(|v| v.as_str())
        .ok_or("YAML 节点缺少 server")?
        .to_string();
    let port = map
        .get(Value::String("port".into()))
        .and_then(|v| v.as_u64())
        .ok_or("YAML 节点缺少 port")? as u16;
    let json_cfg = serde_json::to_value(Value::Mapping(map)).map_err(|e| e.to_string())?;
    Ok(CustomNodeMeta {
        id: storage::generate_id("node"),
        name,
        proxy_type: ptype,
        server,
        port,
        enabled: true,
        config: json_cfg,
        created_at: storage::now_secs(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_trojan_hy2_and_vless_uris() {
        let t = parse_proxy_uri("trojan://secret123@hk.example.com:443?sni=hk.example.com#%E9%A6%99%E6%B8%AF01").unwrap();
        assert_eq!(t.name, "香港01");
        assert_eq!(t.proxy_type, "Trojan");
        assert_eq!(t.server, "hk.example.com");
        assert_eq!(t.port, 443);

        let h = parse_proxy_uri("hy2://pass@jp.example.com:8443?sni=jp.example.com&insecure=1#Tokyo").unwrap();
        assert_eq!(h.name, "Tokyo");
        assert_eq!(h.proxy_type, "Hysteria2");
        assert_eq!(h.config["skip-cert-verify"], true);

        let v = parse_proxy_uri("vless://11111111-1111-1111-1111-111111111111@us.example.com:443?security=reality&sni=apple.com&pbk=abc&sid=01#US-Reality").unwrap();
        assert_eq!(v.name, "US-Reality");
        assert_eq!(v.proxy_type, "VLESS");
        assert_eq!(v.config["reality-opts"]["public-key"], "abc");
    }
}