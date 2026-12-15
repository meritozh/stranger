use serde::{Deserialize, Serialize};
use std::net::IpAddr;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ServiceMatch {
    pub name: String,
    /// "streaming" | "music" | "download" | "other"
    pub category: String,
    /// "overseas" | "domestic" | "global"
    pub region: String,
    /// Recommended suffix for DOMAIN-SUFFIX rules
    pub rule_domain: String,
}

struct DomainRule {
    suffix: &'static str,
    name: &'static str,
    category: &'static str,
    region: &'static str,
    rule_domain: &'static str,
}

const STREAMING_DOMAIN_RULES: &[DomainRule] = &[
    // ---- Overseas Video & Audio Streaming ----
    DomainRule { suffix: "googlevideo.com", name: "YouTube", category: "streaming", region: "overseas", rule_domain: "googlevideo.com" },
    DomainRule { suffix: "youtube.com", name: "YouTube", category: "streaming", region: "overseas", rule_domain: "youtube.com" },
    DomainRule { suffix: "youtu.be", name: "YouTube", category: "streaming", region: "overseas", rule_domain: "youtube.com" },
    DomainRule { suffix: "ytimg.com", name: "YouTube", category: "streaming", region: "overseas", rule_domain: "ytimg.com" },
    DomainRule { suffix: "youtubei.googleapis.com", name: "YouTube", category: "streaming", region: "overseas", rule_domain: "youtubei.googleapis.com" },

    DomainRule { suffix: "nflxvideo.net", name: "Netflix", category: "streaming", region: "overseas", rule_domain: "nflxvideo.net" },
    DomainRule { suffix: "nflxso.net", name: "Netflix", category: "streaming", region: "overseas", rule_domain: "nflxso.net" },
    DomainRule { suffix: "nflximg.net", name: "Netflix", category: "streaming", region: "overseas", rule_domain: "nflximg.net" },
    DomainRule { suffix: "nflximg.com", name: "Netflix", category: "streaming", region: "overseas", rule_domain: "nflximg.com" },
    DomainRule { suffix: "nflxext.com", name: "Netflix", category: "streaming", region: "overseas", rule_domain: "nflxext.com" },
    DomainRule { suffix: "netflix.com", name: "Netflix", category: "streaming", region: "overseas", rule_domain: "netflix.com" },
    DomainRule { suffix: "netflix.net", name: "Netflix", category: "streaming", region: "overseas", rule_domain: "netflix.net" },

    DomainRule { suffix: "dssott.com", name: "Disney+", category: "streaming", region: "overseas", rule_domain: "dssott.com" },
    DomainRule { suffix: "disneyplus.com", name: "Disney+", category: "streaming", region: "overseas", rule_domain: "disneyplus.com" },
    DomainRule { suffix: "disney-plus.net", name: "Disney+", category: "streaming", region: "overseas", rule_domain: "disney-plus.net" },
    DomainRule { suffix: "bamgrid.com", name: "Disney+", category: "streaming", region: "overseas", rule_domain: "bamgrid.com" },
    DomainRule { suffix: "disneystreaming.com", name: "Disney+", category: "streaming", region: "overseas", rule_domain: "disneystreaming.com" },

    DomainRule { suffix: "ttvnw.net", name: "Twitch", category: "streaming", region: "overseas", rule_domain: "ttvnw.net" },
    DomainRule { suffix: "twitch.tv", name: "Twitch", category: "streaming", region: "overseas", rule_domain: "twitch.tv" },
    DomainRule { suffix: "jtvnw.net", name: "Twitch", category: "streaming", region: "overseas", rule_domain: "jtvnw.net" },

    DomainRule { suffix: "tiktokv.com", name: "TikTok", category: "streaming", region: "overseas", rule_domain: "tiktokv.com" },
    DomainRule { suffix: "tiktokcdn.com", name: "TikTok", category: "streaming", region: "overseas", rule_domain: "tiktokcdn.com" },
    DomainRule { suffix: "tiktokcdn-us.com", name: "TikTok", category: "streaming", region: "overseas", rule_domain: "tiktokcdn-us.com" },
    DomainRule { suffix: "tiktok.com", name: "TikTok", category: "streaming", region: "overseas", rule_domain: "tiktok.com" },
    DomainRule { suffix: "musical.ly", name: "TikTok", category: "streaming", region: "overseas", rule_domain: "musical.ly" },

    DomainRule { suffix: "aiv-cdn.net", name: "Prime Video", category: "streaming", region: "overseas", rule_domain: "aiv-cdn.net" },
    DomainRule { suffix: "aiv-delivery.net", name: "Prime Video", category: "streaming", region: "overseas", rule_domain: "aiv-delivery.net" },
    DomainRule { suffix: "primevideo.com", name: "Prime Video", category: "streaming", region: "overseas", rule_domain: "primevideo.com" },
    DomainRule { suffix: "pv-cdn.net", name: "Prime Video", category: "streaming", region: "overseas", rule_domain: "pv-cdn.net" },

    DomainRule { suffix: "tv.apple.com", name: "Apple TV+", category: "streaming", region: "overseas", rule_domain: "tv.apple.com" },
    DomainRule { suffix: "hls.itunes.apple.com", name: "Apple TV+", category: "streaming", region: "overseas", rule_domain: "hls.itunes.apple.com" },
    DomainRule { suffix: "play-edge.itunes.apple.com", name: "Apple TV+", category: "streaming", region: "overseas", rule_domain: "play-edge.itunes.apple.com" },
    DomainRule { suffix: "uts-api.itunes.apple.com", name: "Apple TV+", category: "streaming", region: "overseas", rule_domain: "uts-api.itunes.apple.com" },

    DomainRule { suffix: "hbomax.com", name: "Max", category: "streaming", region: "overseas", rule_domain: "hbomax.com" },
    DomainRule { suffix: "hbomaxcdn.com", name: "Max", category: "streaming", region: "overseas", rule_domain: "hbomaxcdn.com" },
    DomainRule { suffix: "hbo.com", name: "Max", category: "streaming", region: "overseas", rule_domain: "hbo.com" },
    DomainRule { suffix: "max.com", name: "Max", category: "streaming", region: "overseas", rule_domain: "max.com" },

    DomainRule { suffix: "hulustream.com", name: "Hulu", category: "streaming", region: "overseas", rule_domain: "hulustream.com" },
    DomainRule { suffix: "huluim.com", name: "Hulu", category: "streaming", region: "overseas", rule_domain: "huluim.com" },
    DomainRule { suffix: "hulu.com", name: "Hulu", category: "streaming", region: "overseas", rule_domain: "hulu.com" },

    DomainRule { suffix: "scdn.co", name: "Spotify", category: "streaming", region: "overseas", rule_domain: "scdn.co" },
    DomainRule { suffix: "spotifycdn.com", name: "Spotify", category: "streaming", region: "overseas", rule_domain: "spotifycdn.com" },
    DomainRule { suffix: "spotify.com", name: "Spotify", category: "streaming", region: "overseas", rule_domain: "spotify.com" },

    DomainRule { suffix: "biliintl.com", name: "Bilibili Global", category: "streaming", region: "overseas", rule_domain: "biliintl.com" },
    DomainRule { suffix: "bstarstatic.com", name: "Bilibili Global", category: "streaming", region: "overseas", rule_domain: "bstarstatic.com" },

    DomainRule { suffix: "nicovideo.jp", name: "Niconico", category: "streaming", region: "overseas", rule_domain: "nicovideo.jp" },
    DomainRule { suffix: "dmc.nico", name: "Niconico", category: "streaming", region: "overseas", rule_domain: "dmc.nico" },
    DomainRule { suffix: "vimeocdn.com", name: "Vimeo", category: "streaming", region: "overseas", rule_domain: "vimeocdn.com" },
    DomainRule { suffix: "vimeo.com", name: "Vimeo", category: "streaming", region: "overseas", rule_domain: "vimeo.com" },
    DomainRule { suffix: "dazn.com", name: "DAZN", category: "streaming", region: "overseas", rule_domain: "dazn.com" },
    DomainRule { suffix: "bahamut.com.tw", name: "Bahamut", category: "streaming", region: "overseas", rule_domain: "bahamut.com.tw" },
    DomainRule { suffix: "gamer.com.tw", name: "Bahamut", category: "streaming", region: "overseas", rule_domain: "gamer.com.tw" },
    DomainRule { suffix: "abema.tv", name: "AbemaTV", category: "streaming", region: "overseas", rule_domain: "abema.tv" },
    DomainRule { suffix: "abematv.akamaized.net", name: "AbemaTV", category: "streaming", region: "overseas", rule_domain: "abematv.akamaized.net" },

    // ---- Domestic Video & Audio Streaming ----
    DomainRule { suffix: "mcdn.bilivideo.cn", name: "Bilibili", category: "streaming", region: "domestic", rule_domain: "bilivideo.cn" },
    DomainRule { suffix: "bilivideo.com", name: "Bilibili", category: "streaming", region: "domestic", rule_domain: "bilivideo.com" },
    DomainRule { suffix: "bilivideo.cn", name: "Bilibili", category: "streaming", region: "domestic", rule_domain: "bilivideo.cn" },
    DomainRule { suffix: "hdslb.com", name: "Bilibili", category: "streaming", region: "domestic", rule_domain: "hdslb.com" },
    DomainRule { suffix: "bilibili.com", name: "Bilibili", category: "streaming", region: "domestic", rule_domain: "bilibili.com" },
    DomainRule { suffix: "biliapi.net", name: "Bilibili", category: "streaming", region: "domestic", rule_domain: "biliapi.net" },
    DomainRule { suffix: "biliapi.com", name: "Bilibili", category: "streaming", region: "domestic", rule_domain: "biliapi.com" },
    DomainRule { suffix: "acgvideo.com", name: "Bilibili", category: "streaming", region: "domestic", rule_domain: "acgvideo.com" },

    DomainRule { suffix: "douyinvod.com", name: "Douyin", category: "streaming", region: "domestic", rule_domain: "douyinvod.com" },
    DomainRule { suffix: "douyin.com", name: "Douyin", category: "streaming", region: "domestic", rule_domain: "douyin.com" },
    DomainRule { suffix: "douyinpic.com", name: "Douyin", category: "streaming", region: "domestic", rule_domain: "douyinpic.com" },
    DomainRule { suffix: "bytevcloudapi.com", name: "Douyin", category: "streaming", region: "domestic", rule_domain: "bytevcloudapi.com" },
    DomainRule { suffix: "amemv.com", name: "Douyin", category: "streaming", region: "domestic", rule_domain: "amemv.com" },

    DomainRule { suffix: "iqiyi.com", name: "iQIYI", category: "streaming", region: "domestic", rule_domain: "iqiyi.com" },
    DomainRule { suffix: "qiyi.com", name: "iQIYI", category: "streaming", region: "domestic", rule_domain: "qiyi.com" },
    DomainRule { suffix: "71.am", name: "iQIYI", category: "streaming", region: "domestic", rule_domain: "71.am" },
    DomainRule { suffix: "qy.net", name: "iQIYI", category: "streaming", region: "domestic", rule_domain: "qy.net" },
    DomainRule { suffix: "iqiyipic.com", name: "iQIYI", category: "streaming", region: "domestic", rule_domain: "iqiyipic.com" },

    DomainRule { suffix: "video.qq.com", name: "Tencent Video", category: "streaming", region: "domestic", rule_domain: "video.qq.com" },
    DomainRule { suffix: "v.qq.com", name: "Tencent Video", category: "streaming", region: "domestic", rule_domain: "v.qq.com" },
    DomainRule { suffix: "vqq.com", name: "Tencent Video", category: "streaming", region: "domestic", rule_domain: "vqq.com" },

    DomainRule { suffix: "youku.com", name: "Youku", category: "streaming", region: "domestic", rule_domain: "youku.com" },
    DomainRule { suffix: "ykimg.com", name: "Youku", category: "streaming", region: "domestic", rule_domain: "ykimg.com" },

    DomainRule { suffix: "mgtv.com", name: "MangoTV", category: "streaming", region: "domestic", rule_domain: "mgtv.com" },
    DomainRule { suffix: "imgo.tv", name: "MangoTV", category: "streaming", region: "domestic", rule_domain: "imgo.tv" },
    DomainRule { suffix: "hitv.com", name: "MangoTV", category: "streaming", region: "domestic", rule_domain: "hitv.com" },

    DomainRule { suffix: "kuaishou.com", name: "Kuaishou", category: "streaming", region: "domestic", rule_domain: "kuaishou.com" },
    DomainRule { suffix: "kwimgs.com", name: "Kuaishou", category: "streaming", region: "domestic", rule_domain: "kwimgs.com" },
    DomainRule { suffix: "yximgs.com", name: "Kuaishou", category: "streaming", region: "domestic", rule_domain: "yximgs.com" },

    DomainRule { suffix: "xhscdn.com", name: "Xiaohongshu", category: "streaming", region: "domestic", rule_domain: "xhscdn.com" },
    DomainRule { suffix: "xiaohongshu.com", name: "Xiaohongshu", category: "streaming", region: "domestic", rule_domain: "xiaohongshu.com" },

    DomainRule { suffix: "music.126.net", name: "NetEase Music", category: "streaming", region: "domestic", rule_domain: "music.126.net" },
    DomainRule { suffix: "music.163.com", name: "NetEase Music", category: "streaming", region: "domestic", rule_domain: "music.163.com" },
    DomainRule { suffix: "stream.qqmusic.qq.com", name: "QQ Music", category: "streaming", region: "domestic", rule_domain: "qqmusic.qq.com" },
    DomainRule { suffix: "y.qq.com", name: "QQ Music", category: "streaming", region: "domestic", rule_domain: "y.qq.com" },
];

struct ProcessRule {
    keyword: &'static str,
    name: &'static str,
    category: &'static str,
    region: &'static str,
}

const STREAMING_PROCESS_RULES: &[ProcessRule] = &[
    ProcessRule { keyword: "spotify", name: "Spotify", category: "streaming", region: "overseas" },
    ProcessRule { keyword: "bilibili", name: "Bilibili", category: "streaming", region: "domestic" },
    ProcessRule { keyword: "iqiyi", name: "iQIYI", category: "streaming", region: "domestic" },
    ProcessRule { keyword: "tencentvideo", name: "Tencent Video", category: "streaming", region: "domestic" },
    ProcessRule { keyword: "youku", name: "Youku", category: "streaming", region: "domestic" },
    ProcessRule { keyword: "neteasemusic", name: "NetEase Music", category: "streaming", region: "domestic" },
    ProcessRule { keyword: "qqmusic", name: "QQ Music", category: "streaming", region: "domestic" },
    ProcessRule { keyword: "infuse", name: "Infuse Media", category: "streaming", region: "global" },
    ProcessRule { keyword: "iina", name: "IINA Media", category: "streaming", region: "global" },
    ProcessRule { keyword: "plex", name: "Plex Media", category: "streaming", region: "global" },
    ProcessRule { keyword: "jellyfin", name: "Jellyfin Media", category: "streaming", region: "global" },
    ProcessRule { keyword: "emby", name: "Emby Media", category: "streaming", region: "global" },
];

fn domain_matches_suffix(host_lower: &str, suffix: &str) -> bool {
    host_lower == suffix
        || (host_lower.len() > suffix.len()
            && host_lower.ends_with(suffix)
            && host_lower.as_bytes()[host_lower.len() - suffix.len() - 1] == b'.')
}

pub fn is_ip_host(host: &str) -> bool {
    let trimmed = host.trim().trim_matches(|c| c == '[' || c == ']');
    trimmed.parse::<IpAddr>().is_ok()
}

/// Extract a sensible domain suffix for `DOMAIN-SUFFIX` rule generation.
/// Returns `None` for IP addresses or invalid/empty hosts.
pub fn extract_rule_domain(host: &str) -> Option<String> {
    let h = host.trim().trim_end_matches('.').to_ascii_lowercase();
    if h.is_empty() || h == "-" || is_ip_host(&h) {
        return None;
    }
    let parts: Vec<&str> = h.split('.').filter(|p| !p.is_empty()).collect();
    if parts.len() <= 2 {
        return Some(h);
    }
    let last2 = format!("{}.{}", parts[parts.len() - 2], parts[parts.len() - 1]);
    const MULTI_TLDS: &[&str] = &[
        "com.cn", "net.cn", "org.cn", "gov.cn", "edu.cn", "co.uk", "org.uk", "ac.uk",
        "co.jp", "ne.jp", "or.jp", "com.hk", "com.tw", "com.sg", "com.au", "co.kr",
    ];
    if MULTI_TLDS.contains(&last2.as_str()) && parts.len() >= 3 {
        Some(format!(
            "{}.{}.{}",
            parts[parts.len() - 3],
            parts[parts.len() - 2],
            parts[parts.len() - 1]
        ))
    } else {
        Some(last2)
    }
}

/// Classify a connection / traffic entry using host, optional process name, and matched rule payload.
pub fn classify_service(host: &str, process: &str, rule_payload: &str) -> Option<ServiceMatch> {
    let h = host.trim().trim_end_matches('.').to_ascii_lowercase();
    if !h.is_empty() && h != "-" && !is_ip_host(&h) {
        for r in STREAMING_DOMAIN_RULES {
            if domain_matches_suffix(&h, r.suffix) {
                return Some(ServiceMatch {
                    name: r.name.to_string(),
                    category: r.category.to_string(),
                    region: r.region.to_string(),
                    rule_domain: r.rule_domain.to_string(),
                });
            }
        }
        // Generic video/CDN host hint for self-hosted Emby / Jellyfin / Plex
        if h.contains("emby") {
            return Some(ServiceMatch {
                name: "Emby".into(),
                category: "streaming".into(),
                region: "global".into(),
                rule_domain: extract_rule_domain(&h).unwrap_or(h),
            });
        }
        if h.contains("jellyfin") {
            return Some(ServiceMatch {
                name: "Jellyfin".into(),
                category: "streaming".into(),
                region: "global".into(),
                rule_domain: extract_rule_domain(&h).unwrap_or(h),
            });
        }
        if h.contains("plex.direct") || h.contains("plex.tv") {
            return Some(ServiceMatch {
                name: "Plex".into(),
                category: "streaming".into(),
                region: "global".into(),
                rule_domain: extract_rule_domain(&h).unwrap_or(h),
            });
        }
    }

    // Fallback 1: check rule payload hints (e.g. RULE-SET named "YouTube" / "Netflix" / "Streaming")
    let rp = rule_payload.trim().to_ascii_lowercase();
    if !rp.is_empty() {
        let inferred: Option<(&str, &str)> = if rp.contains("youtube") {
            Some(("YouTube", "overseas"))
        } else if rp.contains("netflix") {
            Some(("Netflix", "overseas"))
        } else if rp.contains("disney") {
            Some(("Disney+", "overseas"))
        } else if rp.contains("tiktok") {
            Some(("TikTok", "overseas"))
        } else if rp.contains("spotify") {
            Some(("Spotify", "overseas"))
        } else if rp.contains("bilibili") {
            Some(("Bilibili", "domestic"))
        } else if rp.contains("emby") {
            Some(("Emby", "global"))
        } else if rp.contains("streaming") || rp.contains("media") {
            Some(("Streaming", "global"))
        } else {
            None
        };
        if let Some((name, region)) = inferred {
            return Some(ServiceMatch {
                name: name.into(),
                category: "streaming".into(),
                region: region.into(),
                rule_domain: extract_rule_domain(&h).unwrap_or_default(),
            });
        }
    }

    // Fallback 2: macOS process name hint (especially useful when host is raw IP or generic CDN)
    let p = process.trim().to_ascii_lowercase();
    if !p.is_empty() && p != "unknown" {
        for pr in STREAMING_PROCESS_RULES {
            if p.contains(pr.keyword) {
                return Some(ServiceMatch {
                    name: pr.name.to_string(),
                    category: pr.category.to_string(),
                    region: pr.region.to_string(),
                    rule_domain: extract_rule_domain(&h).unwrap_or_default(),
                });
            }
        }
    }

    None
}

/// Determine whether a mihomo `chains` list routes through a proxy (not DIRECT/REJECT/PASS).
pub fn is_proxied_chains(chains: &[String]) -> bool {
    if chains.is_empty() {
        return false;
    }
    let last = chains.last().map(|s| s.trim().to_ascii_uppercase()).unwrap_or_default();
    let first = chains.first().map(|s| s.trim().to_ascii_uppercase()).unwrap_or_default();
    let is_local = |s: &str| {
        matches!(
            s,
            "" | "DIRECT" | "REJECT" | "REJECT-DROP" | "PASS" | "COMPATIBLE"
        )
    };
    !is_local(&first) && !is_local(&last)
}

pub fn primary_policy(chains: &[String]) -> String {
    chains
        .last()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "DIRECT".to_string())
}

pub fn format_rule_tag(rule: &str, rule_payload: &str) -> String {
    let r = rule.trim();
    let p = rule_payload.trim();
    if r.is_empty() {
        return "MATCH".to_string();
    }
    if p.is_empty() {
        r.to_string()
    } else {
        format!("{r}:{p}")
    }
}

pub fn build_suggested_rule(host: &str, process: &str, service_rule_domain: &str, action: &str) -> String {
    let target = action.trim();
    let target = if target.is_empty() { "DIRECT" } else { target };

    if !service_rule_domain.trim().is_empty() && !is_ip_host(service_rule_domain) {
        return format!("DOMAIN-SUFFIX,{},{target}", service_rule_domain.trim());
    }
    if let Some(dom) = extract_rule_domain(host) {
        return format!("DOMAIN-SUFFIX,{dom},{target}");
    }
    let trimmed_host = host.trim();
    if is_ip_host(trimmed_host) {
        let cidr = if trimmed_host.contains(':') {
            format!("{trimmed_host}/128")
        } else {
            format!("{trimmed_host}/32")
        };
        return format!("IP-CIDR,{cidr},{target},no-resolve");
    }
    let proc_clean = process.trim();
    if !proc_clean.is_empty() && proc_clean != "Unknown" {
        return format!("PROCESS-NAME,{proc_clean},{target}");
    }
    format!("DOMAIN-SUFFIX,{trimmed_host},{target}")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn classifies_streaming_cdn_subdomains() {
        let yt = classify_service("rr3---sn-ogueln7s.googlevideo.com", "", "").unwrap();
        assert_eq!(yt.name, "YouTube");
        assert_eq!(yt.category, "streaming");
        assert_eq!(yt.region, "overseas");
        assert_eq!(yt.rule_domain, "googlevideo.com");

        let bili = classify_service("upos-sz-mirrorcos.bilivideo.com", "", "").unwrap();
        assert_eq!(bili.name, "Bilibili");
        assert_eq!(bili.region, "domestic");
        assert_eq!(bili.rule_domain, "bilivideo.com");

        let nf = classify_service("ipv4-c001-hkg001-ix.1.oca.nflxvideo.net", "", "").unwrap();
        assert_eq!(nf.name, "Netflix");
        assert_eq!(nf.region, "overseas");
    }

    #[test]
    fn falls_back_to_process_for_ip_hosts() {
        let m = classify_service("104.18.12.34", "Infuse", "").unwrap();
        assert_eq!(m.name, "Infuse Media");
        assert_eq!(m.category, "streaming");
    }

    #[test]
    fn extracts_rule_domains_and_proxy_detection() {
        assert_eq!(extract_rule_domain("cdn.sub.example.com.cn").as_deref(), Some("example.com.cn"));
        assert_eq!(extract_rule_domain("1.1.1.1"), None);
        assert!(is_proxied_chains(&["HK-01".into(), "PROXY".into()]));
        assert!(!is_proxied_chains(&["DIRECT".into()]));
        assert!(!is_proxied_chains(&["REJECT".into()]));
        assert_eq!(
            build_suggested_rule("1.2.3.4", "", "", "DIRECT"),
            "IP-CIDR,1.2.3.4/32,DIRECT,no-resolve"
        );
    }
}