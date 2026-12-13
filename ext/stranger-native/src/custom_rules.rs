use crate::storage;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CustomRule {
    pub id: String,
    pub enabled: bool,
    pub order: i32,
    pub rule_type: String, // "DOMAIN-SUFFIX" | "DOMAIN" | "DOMAIN-KEYWORD" | "PROCESS-NAME" | "IP-CIDR" | "MATCH"
    pub payload: String,
    pub target: String, // "DIRECT" | "REJECT" | policy group | specific proxy node
    #[serde(default)]
    pub note: String,
    pub updated_at: u64,
}

impl CustomRule {
    pub fn to_clash_rule_line(&self) -> String {
        let rtype = self.rule_type.trim().to_ascii_uppercase();
        let payload = self.payload.trim();
        let target = self.target.trim();
        if rtype == "MATCH" {
            format!("MATCH,{target}")
        } else if rtype == "IP-CIDR" || rtype == "IP-CIDR6" {
            format!("{rtype},{payload},{target},no-resolve")
        } else {
            format!("{rtype},{payload},{target}")
        }
    }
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
            note: "".into(),
            updated_at: 0,
        };
        assert_eq!(r3.to_clash_rule_line(), "MATCH,PROXY");
    }
}