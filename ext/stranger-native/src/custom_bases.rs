use crate::storage;
use serde::{Deserialize, Serialize};
use serde_yaml::{Mapping, Value};
use std::fs;
use std::path::PathBuf;

/// Metadata for a standalone custom Base YAML config (DNS, sniffer, geodata, general mihomo options).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CustomBaseMeta {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub description: String,
    pub updated_at: u64,
}

pub fn bases_dir() -> PathBuf {
    let d = storage::data_dir().join("bases");
    let _ = fs::create_dir_all(&d);
    d
}

fn bases_index_path() -> PathBuf {
    storage::data_dir().join("custom_bases.json")
}

pub fn load_bases() -> Vec<CustomBaseMeta> {
    let _ = bases_dir();
    fs::read_to_string(bases_index_path())
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

pub fn save_bases(list: &[CustomBaseMeta]) -> Result<(), String> {
    let raw = serde_json::to_string_pretty(list).map_err(|e| e.to_string())?;
    fs::write(bases_index_path(), raw).map_err(|e| e.to_string())
}

pub fn base_yaml_path(id: &str) -> PathBuf {
    bases_dir().join(format!("{}.yaml", storage::sanitize_id(id)))
}

pub fn read_base_yaml(id: &str) -> Result<String, String> {
    fs::read_to_string(base_yaml_path(id)).map_err(|e| format!("读取 Base 配置失败: {e}"))
}

pub fn write_base_yaml(id: &str, content: &str) -> Result<(), String> {
    fs::write(base_yaml_path(id), content).map_err(|e| format!("写入 Base 配置失败: {e}"))
}

pub fn load_base_mapping(id: &str) -> Option<Mapping> {
    let yaml = read_base_yaml(id).ok()?;
    match serde_yaml::from_str::<Value>(&yaml).ok()? {
        Value::Mapping(m) => Some(m),
        _ => None,
    }
}
