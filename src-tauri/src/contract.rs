use serde::{Deserialize, Serialize};

use crate::secret::Secret;

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum DecisionAction {
    Harvest,
    Archive,
    Delete,
    Snooze,
    Keep,
    KeepGoing,
    Unkeep,
    Wake,
}

impl DecisionAction {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Harvest => "harvest",
            Self::Archive => "archive",
            Self::Delete => "delete",
            Self::Snooze => "snooze",
            Self::Keep => "keep",
            Self::KeepGoing => "keep_going",
            Self::Unkeep => "unkeep",
            Self::Wake => "wake",
        }
    }
}

#[derive(Deserialize, Clone, Debug)]
pub struct TailsRequest {
    pub ids: Vec<String>,
    pub max_chars: u32,
}

// serde ignores every other field; responses are never parsed into a JSON value tree
#[derive(Deserialize, Debug)]
pub struct Envelope {
    pub kind: String,
    pub version: u64,
    #[serde(default)]
    pub message: Option<String>,
}

#[derive(Deserialize, Clone, Debug)]
pub struct DecideRequest {
    pub action: DecisionAction,
    pub id: String,
    pub mtime: String,
    pub fingerprint: Option<String>,
    pub until: Option<String>,
}

#[derive(Deserialize, Clone, Debug)]
pub struct HandoffRequest {
    pub project_key: String,
    pub agent: String,
}

#[derive(Deserialize, Clone, Debug)]
pub struct ResumeRequest {
    pub id: String,
}

#[derive(Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum UsageGrouping {
    Project,
    Repo,
    Model,
    Day,
    Session,
    Source,
}

impl UsageGrouping {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Project => "project",
            Self::Repo => "repo",
            Self::Model => "model",
            Self::Day => "day",
            Self::Session => "session",
            Self::Source => "source",
        }
    }
}

#[derive(Deserialize, Clone, Debug)]
pub struct UsageLocalRequest {
    pub since: Option<String>,
    pub by: UsageGrouping,
}

#[derive(Deserialize, Clone, Copy, Debug, Default, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum ReportMode {
    Cached,
    #[default]
    Default,
    Refresh,
}

#[derive(Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum TokenReport {
    All,
    Key,
    Activity,
    Credits,
}

impl TokenReport {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::All => "all",
            Self::Key => "key",
            Self::Activity => "activity",
            Self::Credits => "credits",
        }
    }
}

#[derive(Deserialize, Clone, Debug)]
pub struct UsageSubscriptionRequest {
    pub account: String,
    #[serde(default)]
    pub mode: ReportMode,
}

#[derive(Deserialize, Clone, Debug)]
pub struct UsageTokenRequest {
    pub account: String,
    #[serde(default)]
    pub mode: ReportMode,
    pub report: Option<TokenReport>,
    pub days: Option<u32>,
}

#[derive(Deserialize, Clone, Debug, Default)]
pub struct UsageAccountsRequest {
    #[serde(default)]
    pub all: bool,
}

#[derive(Deserialize, Clone, Debug)]
pub struct UsageAccountAddRequest {
    pub provider: String,
    pub label: String,
    pub secrets: Secret,
}

#[derive(Deserialize, Clone, Debug)]
pub struct UsageAccountUpdateRequest {
    pub id: String,
    pub secrets: Secret,
}

#[derive(Deserialize, Clone, Debug)]
pub struct UsageAccountRequest {
    pub id: String,
}

#[derive(Serialize, Clone, Debug)]
pub struct TerminalLaunch {
    pub command: String,
    pub launched: bool,
    pub via: TerminalKind,
}

#[derive(Serialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum TerminalKind {
    Iterm2,
    Custom,
}

#[derive(Serialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum RlSource {
    Env,
    Settings,
    Installed,
    LoginShell,
    Fallback,
    Missing,
}

#[derive(Serialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum ShellProbeState {
    Ok,
    TimedOut,
    Failed,
    Skipped,
}

#[derive(Serialize, Clone, Debug)]
pub struct AppInfo {
    pub rl_command: Vec<String>,
    pub rl_source: RlSource,
    pub shell_probe: ShellProbeState,
    pub environment_label: Option<String>,
    pub world_root: Option<String>,
    pub resume_dry_run: bool,
    pub terminal: TerminalKind,
    pub settings_path: String,
    pub home_dir: String,
}

#[derive(Serialize, Clone, Copy, Debug)]
pub struct CloseRequested {
    pub finish_in_ms: u64,
}

#[derive(Serialize, Debug, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum InstallState {
    Missing,
    TooOld,
    Outdated,
    Current,
}

#[derive(Serialize, Debug, Clone, PartialEq, Eq)]
pub struct SetupStatus {
    pub state: InstallState,
    pub installed: Option<String>,
    pub minimum: String,
    pub latest: String,
    pub latest_supports_usage: bool,
    pub uv_available: bool,
    pub can_install: bool,
}

#[derive(Serialize, Deserialize, Debug, Clone, Copy, PartialEq, Eq)]
pub struct SetupPrefs {
    #[serde(default)]
    pub onboarded: bool,
    #[serde(default = "default_true")]
    pub prompt_updates: bool,
}

impl Default for SetupPrefs {
    fn default() -> Self {
        Self {
            onboarded: false,
            prompt_updates: true,
        }
    }
}

fn default_true() -> bool {
    true
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::secret::MAX_SECRET_BYTES;
    use serde_json::json;

    #[test]
    fn usage_report_requests_deserialize_from_the_page_payloads() {
        let local: UsageLocalRequest =
            serde_json::from_value(json!({"since": "2026-11-21", "by": "model"})).expect("local");
        assert_eq!(local.since.as_deref(), Some("2026-11-21"));
        assert_eq!(local.by, UsageGrouping::Model);
        let all: UsageLocalRequest =
            serde_json::from_value(json!({"since": null, "by": "source"})).expect("all");
        assert_eq!(all.since, None);
        let repo: UsageLocalRequest =
            serde_json::from_value(json!({"since": null, "by": "repo"})).expect("repo");
        assert_eq!(repo.by, UsageGrouping::Repo);

        let subscription: UsageSubscriptionRequest =
            serde_json::from_value(json!({"account": "codex-1", "mode": "cached"}))
                .expect("subscription");
        assert_eq!(subscription.account, "codex-1");
        assert_eq!(subscription.mode, ReportMode::Cached);
        let plain: UsageSubscriptionRequest =
            serde_json::from_value(json!({"account": "codex-1"})).expect("default mode");
        assert_eq!(plain.mode, ReportMode::Default);

        let token: UsageTokenRequest = serde_json::from_value(json!({
            "account": "a1", "mode": "refresh", "report": "all", "days": 7
        }))
        .expect("token");
        assert_eq!(token.mode, ReportMode::Refresh);
        assert_eq!(token.report, Some(TokenReport::All));
        assert_eq!(token.days, Some(7));

        let accounts: UsageAccountsRequest =
            serde_json::from_value(json!({"all": true})).expect("accounts");
        assert!(accounts.all);
        let listed: UsageAccountsRequest = serde_json::from_value(json!({})).expect("empty");
        assert!(!listed.all);
        let removed: UsageAccountRequest =
            serde_json::from_value(json!({"id": "a1"})).expect("account");
        assert_eq!(removed.id, "a1");
    }

    #[test]
    fn account_requests_deserialize_their_secrets_into_json_bytes() {
        let add: UsageAccountAddRequest = serde_json::from_value(json!({
            "provider": "openrouter",
            "label": "Team",
            "secrets": {"api_key": "sk-1", "management_key": "m-1"}
        }))
        .expect("add");
        assert_eq!(add.provider, "openrouter");
        assert_eq!(add.label, "Team");
        assert_eq!(
            add.secrets.expose(),
            br#"{"api_key":"sk-1","management_key":"m-1"}"#
        );
        let update: UsageAccountUpdateRequest =
            serde_json::from_value(json!({"id": "a1", "secrets": {"api_key": "sk-2"}}))
                .expect("update");
        assert_eq!(update.id, "a1");
        assert_eq!(update.secrets.expose(), br#"{"api_key":"sk-2"}"#);
    }

    #[test]
    fn an_update_over_the_cap_is_refused_while_deserializing() {
        let key = "k".repeat(MAX_SECRET_BYTES);
        let error = serde_json::from_value::<UsageAccountUpdateRequest>(
            json!({"id": "a1", "secrets": {"api_key": key}}),
        )
        .expect_err("over the cap");
        assert!(
            error
                .to_string()
                .contains(&crate::secret::over_cap_message()),
            "{error}"
        );
        assert!(!error.to_string().contains("kkkk"), "{error}");
    }

    #[test]
    fn the_debug_form_of_account_requests_redacts_their_secrets() {
        let add: UsageAccountAddRequest = serde_json::from_value(json!({
            "provider": "droid", "label": "Work", "secrets": {"api_key": "fk-canary"}
        }))
        .expect("add");
        let update: UsageAccountUpdateRequest =
            serde_json::from_value(json!({"id": "a1", "secrets": {"api_key": "fk-canary"}}))
                .expect("update");
        for shown in [format!("{add:?}"), format!("{update:?}")] {
            assert!(shown.contains("secrets: Secret(redacted)"), "{shown}");
            assert!(!shown.contains("canary"), "{shown}");
        }
    }
}
