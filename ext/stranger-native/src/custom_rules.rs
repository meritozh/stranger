use crate::storage;
use serde::{Deserialize, Serialize};
use serde_yaml::Value;
use std::fs;
use std::path::PathBuf;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CustomRule {
    pub id: String,
    pub enabled: bool,
    pub order: i32,
    pub rule_type: String,
    pub payload: String,
    pub target: String,
    #[serde(default)]
    pub no_resolve: Option<bool>,
    #[serde(default)]
    pub note: String,
    pub updated_at: u64,
}

impl CustomRule {
    pub fn effective_no_resolve(&self) -> bool {
        match self.no_resolve {
            Some(v) => v,
            None => matches!(
                self.rule_type.trim().to_ascii_uppercase().as_str(),
                "IP-CIDR" | "IP-CIDR6"
            ),
        }
    }

    pub fn to_clash_rule_line(&self) -> String {
        let rtype = self.rule_type.trim().to_ascii_uppercase();
        let payload = self.payload.trim();
        let target = self.target.trim();
        if rtype == "MATCH" {
            format!("MATCH,{target}")
        } else if self.effective_no_resolve() {
            format!("{rtype},{payload},{target},no-resolve")
        } else {
            format!("{rtype},{payload},{target}")
        }
    }
}

pub fn parse_rule_line(raw: &str, order: i32, now: u64) -> Result<CustomRule, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("规则行不能为空".into());
    }
    let parts: Vec<&str> = trimmed.split(',').map(str::trim).collect();
    let rtype = parts[0].to_ascii_uppercase();
    if rtype.is_empty() {
        return Err(format!("无效规则行: {trimmed}"));
    }

    #[cfg(target_os = "ios")]
    if crate::config_merge::is_process_rule_type(&rtype) {
        return Err(format!(
            "iOS 沙盒不支持按进程分流规则 ({rtype})，请移除或改用域名/IP/RULE-SET 规则"
        ));
    }

    if rtype == "MATCH" {
        if parts.len() != 2 || parts[1].is_empty() {
            return Err(format!("MATCH 规则格式应为 MATCH,TARGET: {trimmed}"));
        }
        return Ok(CustomRule {
            id: storage::generate_id(&format!("rule{order}")),
            enabled: true,
            order,
            rule_type: rtype,
            payload: String::new(),
            target: parts[1].to_string(),
            no_resolve: Some(false),
            note: String::new(),
            updated_at: now,
        });
    }

    if parts.len() < 3 || parts[1].is_empty() || parts[2].is_empty() {
        return Err(format!(
            "规则格式应为 TYPE,PAYLOAD,TARGET[,no-resolve]: {trimmed}"
        ));
    }

    let has_no_resolve = parts
        .iter()
        .skip(3)
        .any(|p| p.eq_ignore_ascii_case("no-resolve"));

    Ok(CustomRule {
        id: storage::generate_id(&format!("rule{order}")),
        enabled: true,
        order,
        rule_type: rtype,
        payload: parts[1].to_string(),
        target: parts[2].to_string(),
        no_resolve: Some(has_no_resolve),
        note: String::new(),
        updated_at: now,
    })
}

/// Parse rules from Clash YAML (`rules:\n  - ...`), a bare YAML sequence (`- ...`),
/// or plain lines (`RULE-SET,private,DIRECT`).
pub fn parse_rules_yaml(raw: &str) -> Result<Vec<CustomRule>, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("规则内容不能为空".into());
    }

    let lines: Vec<String> = match serde_yaml::from_str::<Value>(trimmed) {
        Ok(Value::Mapping(map)) => {
            let seq = map
                .get(Value::String("rules".into()))
                .and_then(|v| v.as_sequence())
                .ok_or_else(|| "YAML 对象中必须包含 rules 列表".to_string())?;
            let mut items = Vec::with_capacity(seq.len());
            for item in seq {
                let s = item
                    .as_str()
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .ok_or_else(|| "rules 列表中的每一项必须是字符串".to_string())?;
                items.push(s.to_string());
            }
            items
        }
        Ok(Value::Sequence(seq)) => {
            let mut items = Vec::with_capacity(seq.len());
            for item in seq {
                let s = item
                    .as_str()
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .ok_or_else(|| "规则列表中的每一项必须是字符串".to_string())?;
                items.push(s.to_string());
            }
            items
        }
        _ => {
            // Fallback: plain line-by-line format (strip optional leading `- ` and `#` comments)
            trimmed
                .lines()
                .map(str::trim)
                .filter(|l| !l.is_empty() && !l.starts_with('#') && *l != "rules:")
                .map(|l| {
                    let s = l.strip_prefix('-').map(str::trim).unwrap_or(l);
                    s.trim_matches('"').trim_matches('\'').trim().to_string()
                })
                .filter(|s| !s.is_empty())
                .collect()
        }
    };

    if lines.is_empty() {
        return Err("未解析到任何有效规则".into());
    }

    let now = storage::now_secs();
    let mut out = Vec::with_capacity(lines.len());
    for (idx, line) in lines.iter().enumerate() {
        out.push(parse_rule_line(line, idx as i32, now)?);
    }
    Ok(out)
}

fn custom_rules_path() -> PathBuf {
    storage::data_dir().join("custom_rules.json")
}

pub fn load_rules() -> Vec<CustomRule> {
    let mut items: Vec<CustomRule> = fs::read_to_string(custom_rules_path())
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default();
    items.sort_by_key(|r| r.order);
    items
}

pub fn save_rules(list: &[CustomRule]) -> Result<(), String> {
    let raw = serde_json::to_string_pretty(list).map_err(|e| e.to_string())?;
    fs::write(custom_rules_path(), raw).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn formats_clash_rule_lines_properly() {
        let r1 = CustomRule {
            id: "r1".into(),
            enabled: true,
            order: 0,
            rule_type: "PROCESS-NAME".into(),
            payload: "Cursor".into(),
            target: "US-01".into(),
            no_resolve: None,
            note: "".into(),
            updated_at: 0,
        };
        assert_eq!(r1.to_clash_rule_line(), "PROCESS-NAME,Cursor,US-01");

        let r2 = CustomRule {
            id: "r2".into(),
            enabled: true,
            order: 1,
            rule_type: "IP-CIDR".into(),
            payload: "10.0.0.0/8".into(),
            target: "DIRECT".into(),
            no_resolve: None,
            note: "".into(),
            updated_at: 0,
        };
        assert_eq!(r2.to_clash_rule_line(), "IP-CIDR,10.0.0.0/8,DIRECT,no-resolve");

        let r3 = CustomRule {
            id: "r3".into(),
            enabled: true,
            order: 2,
            rule_type: "MATCH".into(),
            payload: "".into(),
            target: "PROXY".into(),
            no_resolve: None,
            note: "".into(),
            updated_at: 0,
        };
        assert_eq!(r3.to_clash_rule_line(), "MATCH,PROXY");

        let r4 = CustomRule {
            id: "r4".into(),
            enabled: true,
            order: 3,
            rule_type: "RULE-SET".into(),
            payload: "telegramcidr".into(),
            target: "PROXY".into(),
            no_resolve: Some(true),
            note: "".into(),
            updated_at: 0,
        };
        assert_eq!(
            r4.to_clash_rule_line(),
            "RULE-SET,telegramcidr,PROXY,no-resolve"
        );
    }

    #[test]
    fn parses_rules_yaml_matching_clash_format() {
        let yaml = r#"
rules:
  - RULE-SET,applications,DIRECT
  - DOMAIN,clash.razord.top,DIRECT
  - DOMAIN,yacd.haishan.me,DIRECT
  - RULE-SET,private,DIRECT
  - RULE-SET,reject,REJECT
  - RULE-SET,tld-not-cn,PROXY
  - RULE-SET,gfw,PROXY
  - RULE-SET,telegramcidr,PROXY
  - MATCH,DIRECT
"#;
        let parsed = parse_rules_yaml(yaml).unwrap();
        assert_eq!(parsed.len(), 9);
        assert_eq!(parsed[0].rule_type, "RULE-SET");
        assert_eq!(parsed[0].payload, "applications");
        assert_eq!(parsed[0].target, "DIRECT");
        assert_eq!(parsed[0].to_clash_rule_line(), "RULE-SET,applications,DIRECT");

        assert_eq!(parsed[1].to_clash_rule_line(), "DOMAIN,clash.razord.top,DIRECT");
        assert_eq!(parsed[4].to_clash_rule_line(), "RULE-SET,reject,REJECT");
        assert_eq!(parsed[7].to_clash_rule_line(), "RULE-SET,telegramcidr,PROXY");
        assert_eq!(parsed[8].rule_type, "MATCH");
        assert_eq!(parsed[8].payload, "");
        assert_eq!(parsed[8].target, "DIRECT");
        assert_eq!(parsed[8].to_clash_rule_line(), "MATCH,DIRECT");
    }

    #[test]
    fn parses_plain_lines_and_no_resolve() {
        let plain = "\n# comment\nRULE-SET,cncidr,DIRECT,no-resolve\nDOMAIN-SUFFIX,openai.com,PROXY\nMATCH,DIRECT\n";
        let parsed = parse_rules_yaml(plain).unwrap();
        assert_eq!(parsed.len(), 3);
        assert_eq!(parsed[0].to_clash_rule_line(), "RULE-SET,cncidr,DIRECT,no-resolve");
        assert_eq!(parsed[1].to_clash_rule_line(), "DOMAIN-SUFFIX,openai.com,PROXY");
        assert_eq!(parsed[2].to_clash_rule_line(), "MATCH,DIRECT");
    }
}