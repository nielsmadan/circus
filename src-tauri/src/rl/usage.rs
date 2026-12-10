use std::collections::HashMap;
use std::time::Duration;

use serde::de::IgnoredAny;

use super::{RlClient, strings, valid_slug};
use crate::contract::{
    ReportMode, TokenReport, UsageAccountAddRequest, UsageAccountRequest,
    UsageAccountUpdateRequest, UsageAccountsRequest, UsageLocalRequest, UsageSubscriptionRequest,
    UsageTokenRequest,
};
use crate::error::CircusError;
use crate::process::{ProcessRunner, ProcessSpec};
use crate::secret::Secret;

const USAGE_LOCAL_TIMEOUT: Duration = Duration::from_secs(120);
const USAGE_SUBSCRIPTION_TIMEOUT: Duration = Duration::from_secs(45);
const USAGE_TOKEN_TIMEOUT: Duration = Duration::from_secs(90);
const USAGE_ACCOUNT_TIMEOUT: Duration = Duration::from_secs(60);
const USAGE_MAX_DAYS: u32 = 30;
const ACCOUNT_ID_MAX_CHARS: usize = 64;
const PROVIDER_MAX_CHARS: usize = 32;
const LABEL_MAX_CHARS: usize = 64;
const USAGE_LOCAL_KIND: &str = "usage_local";
const USAGE_COMMANDS: &[&str] = &[
    "usage",
    "local",
    "subscription",
    "token",
    "account",
    "list",
    "add",
    "update",
    "remove",
    "unhide",
    "sign-in",
];

fn valid_account_id(id: &str) -> bool {
    valid_slug(id, ACCOUNT_ID_MAX_CHARS)
}

fn valid_provider(provider: &str) -> bool {
    valid_slug(provider, PROVIDER_MAX_CHARS)
}

fn valid_label(label: &str) -> bool {
    (1..=LABEL_MAX_CHARS).contains(&label.chars().count())
        && !label.starts_with('-')
        && !label.chars().any(char::is_control)
}

fn valid_day(text: &str) -> bool {
    let bytes = text.as_bytes();
    bytes.len() == 10
        && bytes.iter().enumerate().all(|(index, b)| match index {
            4 | 7 => *b == b'-',
            _ => b.is_ascii_digit(),
        })
}

fn account_id(id: &str) -> Result<&str, CircusError> {
    if valid_account_id(id) {
        Ok(id)
    } else {
        Err(CircusError::invalid(format!(
            "Circus can't use the account id {id:?}"
        )))
    }
}

fn mode_flag(mode: ReportMode) -> Option<String> {
    match mode {
        ReportMode::Cached => Some("--cached".to_string()),
        ReportMode::Default => None,
        ReportMode::Refresh => Some("--refresh".to_string()),
    }
}

pub fn usage_local_args(req: &UsageLocalRequest) -> Result<Vec<String>, CircusError> {
    let period = match &req.since {
        Some(day) if valid_day(day) => format!("--since={day}"),
        Some(day) => return Err(CircusError::invalid(format!("invalid since day: {day:?}"))),
        None => "--all".to_string(),
    };
    Ok(strings(&["usage", "local", "--json"])
        .into_iter()
        .chain([period, format!("--by={}", req.by.as_str())])
        .collect())
}

pub fn usage_subscription_args(req: &UsageSubscriptionRequest) -> Result<Vec<String>, CircusError> {
    let id = account_id(&req.account)?;
    Ok(strings(&["usage", "subscription", "--json"])
        .into_iter()
        .chain([format!("--account={id}")])
        .chain(mode_flag(req.mode))
        .collect())
}

pub fn usage_token_args(req: &UsageTokenRequest) -> Result<Vec<String>, CircusError> {
    let id = account_id(&req.account)?;
    if let Some(days) = req.days {
        if !(1..=USAGE_MAX_DAYS).contains(&days) {
            return Err(CircusError::invalid(format!(
                "days must be 1 to {USAGE_MAX_DAYS}, got {days}"
            )));
        }
        if matches!(req.report, Some(TokenReport::Key | TokenReport::Credits)) {
            return Err(CircusError::invalid(
                "days applies only to the activity report",
            ));
        }
    }
    let report = req
        .report
        .map(|report| format!("--report={}", report.as_str()));
    let days = req.days.map(|days| format!("--days={days}"));
    Ok(strings(&["usage", "token", "--json"])
        .into_iter()
        .chain([format!("--account={id}")])
        .chain(report)
        .chain(days)
        .chain(mode_flag(req.mode))
        .collect())
}

pub fn usage_accounts_args(req: &UsageAccountsRequest) -> Vec<String> {
    let all = req.all.then(|| "--all".to_string());
    strings(&["usage", "account", "list"])
        .into_iter()
        .chain(all)
        .chain(["--json".to_string()])
        .collect()
}

pub fn usage_account_add_args(req: &UsageAccountAddRequest) -> Result<Vec<String>, CircusError> {
    if !valid_provider(&req.provider) {
        return Err(CircusError::invalid(format!(
            "invalid provider: {:?}",
            req.provider
        )));
    }
    if !valid_label(&req.label) {
        return Err(CircusError::invalid(format!(
            "invalid label: {:?}",
            req.label
        )));
    }
    Ok(strings(&["usage", "account", "add", "--json"])
        .into_iter()
        .chain([
            format!("--provider={}", req.provider),
            format!("--label={}", req.label),
        ])
        .collect())
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum AccountVerb {
    Update,
    Remove,
    Unhide,
}

impl AccountVerb {
    fn as_str(self) -> &'static str {
        match self {
            Self::Update => "update",
            Self::Remove => "remove",
            Self::Unhide => "unhide",
        }
    }
}

pub fn usage_account_args(verb: AccountVerb, id: &str) -> Result<Vec<String>, CircusError> {
    let id = account_id(id)?;
    Ok(strings(&[
        "usage",
        "account",
        verb.as_str(),
        "--json",
        "--",
        id,
    ]))
}

pub fn usage_sign_in_args(id: &str) -> Result<Vec<String>, CircusError> {
    let id = account_id(id)?;
    Ok(strings(&["usage", "account", "sign-in", "--", id]))
}

fn names_a_usage_word(arg: &str) -> bool {
    USAGE_COMMANDS.contains(&arg) || arg == "--json" || arg.starts_with("--account=")
}

// before the usage contract, `usage local --json` printed a bare object with no kind
pub(super) fn predates_usage_contract(kind: &str, stdout: &[u8]) -> bool {
    kind == USAGE_LOCAL_KIND
        && serde_json::from_slice::<HashMap<String, IgnoredAny>>(stdout)
            .is_ok_and(|object| !object.contains_key("kind"))
}

pub(super) fn rejects_its_arguments(line: &str) -> bool {
    let Some((prog, error)) = line.split_once(": error: ") else {
        return false;
    };
    if prog != "rl usage" && !prog.starts_with("rl usage ") {
        return false;
    }
    match error.strip_prefix("unrecognized arguments:") {
        Some(args) => args.split_whitespace().any(names_a_usage_word),
        None => error.contains("invalid choice:"),
    }
}

impl<R: ProcessRunner> RlClient<R> {
    pub fn usage_local(&self, req: &UsageLocalRequest) -> Result<Vec<u8>, CircusError> {
        self.call(
            usage_local_args(req)?,
            USAGE_LOCAL_TIMEOUT,
            USAGE_LOCAL_KIND,
        )
    }

    pub fn usage_subscription(
        &self,
        req: &UsageSubscriptionRequest,
    ) -> Result<Vec<u8>, CircusError> {
        self.call(
            usage_subscription_args(req)?,
            USAGE_SUBSCRIPTION_TIMEOUT,
            "subscription",
        )
    }

    pub fn usage_token(&self, req: &UsageTokenRequest) -> Result<Vec<u8>, CircusError> {
        self.call(usage_token_args(req)?, USAGE_TOKEN_TIMEOUT, "token")
    }

    pub fn usage_accounts(&self, req: &UsageAccountsRequest) -> Result<Vec<u8>, CircusError> {
        self.call(
            usage_accounts_args(req),
            USAGE_ACCOUNT_TIMEOUT,
            "usage_accounts",
        )
    }

    pub fn usage_account_add(&self, req: &UsageAccountAddRequest) -> Result<Vec<u8>, CircusError> {
        self.call_with_secrets(usage_account_add_args(req)?, &req.secrets)
    }

    pub fn usage_account_update(
        &self,
        req: &UsageAccountUpdateRequest,
    ) -> Result<Vec<u8>, CircusError> {
        self.call_with_secrets(
            usage_account_args(AccountVerb::Update, &req.id)?,
            &req.secrets,
        )
    }

    pub fn usage_account_remove(&self, req: &UsageAccountRequest) -> Result<Vec<u8>, CircusError> {
        self.call(
            usage_account_args(AccountVerb::Remove, &req.id)?,
            USAGE_ACCOUNT_TIMEOUT,
            "usage_account",
        )
    }

    pub fn usage_account_unhide(&self, req: &UsageAccountRequest) -> Result<Vec<u8>, CircusError> {
        self.call(
            usage_account_args(AccountVerb::Unhide, &req.id)?,
            USAGE_ACCOUNT_TIMEOUT,
            "usage_account",
        )
    }

    fn call_with_secrets(
        &self,
        args: Vec<String>,
        secrets: &Secret,
    ) -> Result<Vec<u8>, CircusError> {
        let spec = ProcessSpec {
            stdin: Some(secrets.clone()),
            ..self.spec(args, USAGE_ACCOUNT_TIMEOUT)?
        };
        self.run(&spec, "usage_account")
            .map_err(|error| CircusError {
                stderr_tail: None,
                ..error
            })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::contract::UsageGrouping;
    use crate::error::ErrorKind;
    use crate::process::OnDeadline;
    use crate::rl::parse_document;
    use crate::rl::tests::{FakeRunner, client, kind_of, output};

    const USAGE_REFUSED: &[u8] = include_bytes!("../../tests/fixtures/usage-account-refused.json");
    const USAGE_LOCAL: &[u8] = include_bytes!("../../../src/test/golden/contract-usage-local.json");
    const USAGE_SUBSCRIPTION: &[u8] =
        include_bytes!("../../../src/test/golden/contract-usage-subscription.json");
    const USAGE_TOKEN: &[u8] = include_bytes!("../../../src/test/golden/contract-usage-token.json");
    const USAGE_ACCOUNTS: &[u8] =
        include_bytes!("../../../src/test/golden/contract-usage-accounts.json");
    const USAGE_ACCOUNT: &[u8] =
        include_bytes!("../../../src/test/golden/contract-usage-account.json");

    fn usage_argvs(account: &str) -> Vec<Vec<String>> {
        let token = |report, days| UsageTokenRequest {
            account: account.to_string(),
            mode: ReportMode::Refresh,
            report,
            days,
        };
        vec![
            usage_local_args(&local_req(Some("2026-11-21"), UsageGrouping::Model)).expect("local"),
            usage_subscription_args(&subscription_req(account, ReportMode::Cached))
                .expect("subscription"),
            usage_token_args(&token(Some(TokenReport::Activity), Some(7))).expect("token"),
            usage_accounts_args(&UsageAccountsRequest { all: true }),
            usage_account_add_args(&add_req("openrouter", "Team", "{}")).expect("add"),
            usage_account_args(AccountVerb::Update, account).expect("update"),
            usage_account_args(AccountVerb::Remove, account).expect("remove"),
            usage_account_args(AccountVerb::Unhide, account).expect("unhide"),
            usage_sign_in_args(account).expect("sign-in"),
        ]
    }

    #[test]
    fn every_usage_token_circus_passes_is_a_usage_command() {
        let account = "codex-0123456789ab";
        for argv in usage_argvs(account) {
            assert_eq!(argv[0], "usage", "{argv:?}");
            for token in argv
                .iter()
                .filter(|t| !t.starts_with("--") && *t != account)
            {
                assert!(
                    USAGE_COMMANDS.contains(&token.as_str()),
                    "{token:?} from {argv:?}"
                );
            }
        }
    }

    #[test]
    fn json_comes_before_the_separator_and_the_id_is_the_last_word() {
        let account = "codex-0123456789ab";
        for argv in usage_argvs(account) {
            if let Some(separator) = argv.iter().position(|t| t == "--") {
                assert_eq!(argv[separator + 1..], [account.to_string()], "{argv:?}");
                assert!(
                    !argv[separator..].contains(&"--json".to_string()),
                    "{argv:?}"
                );
            }
        }
    }

    fn local_req(since: Option<&str>, by: UsageGrouping) -> UsageLocalRequest {
        UsageLocalRequest {
            since: since.map(str::to_string),
            by,
        }
    }

    fn subscription_req(account: &str, mode: ReportMode) -> UsageSubscriptionRequest {
        UsageSubscriptionRequest {
            account: account.to_string(),
            mode,
        }
    }

    fn add_req(provider: &str, label: &str, secrets: &str) -> UsageAccountAddRequest {
        UsageAccountAddRequest {
            provider: provider.to_string(),
            label: label.to_string(),
            secrets: Secret::new(secrets.as_bytes().to_vec()),
        }
    }

    #[test]
    fn usage_local_args_pass_the_period_and_grouping() {
        assert_eq!(
            usage_local_args(&local_req(Some("2026-11-21"), UsageGrouping::Project)).expect("args"),
            strings(&[
                "usage",
                "local",
                "--json",
                "--since=2026-11-21",
                "--by=project"
            ])
        );
        assert_eq!(
            usage_local_args(&local_req(None, UsageGrouping::Source)).expect("args"),
            strings(&["usage", "local", "--json", "--all", "--by=source"])
        );
        assert_eq!(
            usage_local_args(&local_req(None, UsageGrouping::Repo)).expect("args"),
            strings(&["usage", "local", "--json", "--all", "--by=repo"])
        );
        for since in ["2026-1-21", "--all", "2026-11-21T00", "", "2026/11/21"] {
            assert_eq!(
                kind_of(usage_local_args(&local_req(
                    Some(since),
                    UsageGrouping::Day
                ))),
                ErrorKind::InvalidArgument,
                "{since:?}"
            );
        }
    }

    #[test]
    fn usage_report_args_name_the_account_and_mode() {
        let id = "openrouter-0123456789ab";
        for (mode, flag) in [
            (ReportMode::Cached, Some("--cached")),
            (ReportMode::Default, None),
            (ReportMode::Refresh, Some("--refresh")),
        ] {
            let want: Vec<String> = strings(&["usage", "subscription", "--json"])
                .into_iter()
                .chain([format!("--account={id}")])
                .chain(flag.map(str::to_string))
                .collect();
            assert_eq!(
                usage_subscription_args(&subscription_req(id, mode)).expect("args"),
                want
            );
        }
        let token = UsageTokenRequest {
            account: id.to_string(),
            mode: ReportMode::Cached,
            report: Some(TokenReport::All),
            days: Some(30),
        };
        assert_eq!(
            usage_token_args(&token).expect("args"),
            strings(&[
                "usage",
                "token",
                "--json",
                "--account=openrouter-0123456789ab",
                "--report=all",
                "--days=30",
                "--cached"
            ])
        );
        let plain = UsageTokenRequest {
            report: None,
            days: None,
            mode: ReportMode::Default,
            ..token
        };
        assert_eq!(
            usage_token_args(&plain).expect("args"),
            strings(&[
                "usage",
                "token",
                "--json",
                "--account=openrouter-0123456789ab"
            ])
        );
    }

    #[test]
    fn usage_token_args_reject_days_outside_the_range_or_for_key_and_credits() {
        let token = |report, days| UsageTokenRequest {
            account: "a1".to_string(),
            mode: ReportMode::Default,
            report,
            days: Some(days),
        };
        for req in [
            token(None, 0),
            token(None, 31),
            token(Some(TokenReport::Key), 7),
            token(Some(TokenReport::Credits), 7),
        ] {
            assert_eq!(
                kind_of(usage_token_args(&req)),
                ErrorKind::InvalidArgument,
                "{req:?}"
            );
        }
        assert!(usage_token_args(&token(None, 1)).is_ok());
        assert!(usage_token_args(&token(Some(TokenReport::Activity), 30)).is_ok());
    }

    #[test]
    fn account_ids_follow_the_contract_pattern() {
        let longest = format!("a{}", "-".repeat(63));
        for id in [
            "a",
            "0",
            "claude-0123456789ab",
            "0123456789abcdef",
            longest.as_str(),
        ] {
            assert!(valid_account_id(id), "{id:?}");
        }
        let too_long = format!("{longest}a");
        for id in [
            "",
            "--json",
            "-a",
            "-",
            "A1",
            "a_b",
            "a b",
            "a\n",
            "é",
            too_long.as_str(),
        ] {
            assert!(!valid_account_id(id), "{id:?}");
            assert_eq!(
                kind_of(usage_account_args(AccountVerb::Remove, id)),
                ErrorKind::InvalidArgument,
                "{id:?}"
            );
            assert_eq!(
                kind_of(usage_subscription_args(&subscription_req(
                    id,
                    ReportMode::Cached
                ))),
                ErrorKind::InvalidArgument,
                "{id:?}"
            );
        }
    }

    #[test]
    fn account_args_put_the_id_after_the_separator() {
        for (verb, name) in [
            (AccountVerb::Update, "update"),
            (AccountVerb::Remove, "remove"),
            (AccountVerb::Unhide, "unhide"),
        ] {
            assert_eq!(
                usage_account_args(verb, "a1").expect("args"),
                strings(&["usage", "account", name, "--json", "--", "a1"])
            );
        }
        assert_eq!(
            usage_sign_in_args("codex-1").expect("args"),
            strings(&["usage", "account", "sign-in", "--", "codex-1"])
        );
        assert_eq!(
            usage_accounts_args(&UsageAccountsRequest { all: false }),
            strings(&["usage", "account", "list", "--json"])
        );
        assert_eq!(
            usage_accounts_args(&UsageAccountsRequest { all: true }),
            strings(&["usage", "account", "list", "--all", "--json"])
        );
    }

    #[test]
    fn add_args_pass_provider_and_label_as_flag_values() {
        assert_eq!(
            usage_account_add_args(&add_req("opencode-go", "Work key: €", "{}")).expect("args"),
            strings(&[
                "usage",
                "account",
                "add",
                "--json",
                "--provider=opencode-go",
                "--label=Work key: €"
            ])
        );
        let longest = "é".repeat(64);
        assert!(usage_account_add_args(&add_req("droid", &longest, "{}")).is_ok());
        let too_long = "é".repeat(65);
        for (provider, label) in [
            ("droid", "-label"),
            ("droid", "--json"),
            ("droid", ""),
            ("droid", "a\nb"),
            ("droid", "a\u{7}b"),
            ("droid", too_long.as_str()),
            ("", "Work"),
            ("-droid", "Work"),
            ("Droid", "Work"),
            ("open router", "Work"),
        ] {
            assert_eq!(
                kind_of(usage_account_add_args(&add_req(provider, label, "{}"))),
                ErrorKind::InvalidArgument,
                "{provider:?} {label:?}"
            );
        }
    }

    #[test]
    fn add_writes_the_secrets_to_stdin_and_returns_the_outcome() {
        let rl = client(FakeRunner::returning(USAGE_ACCOUNT));
        let secrets = r#"{"api_key":"fk-canary"}"#;
        let bytes = rl
            .usage_account_add(&add_req("droid", "Work", secrets))
            .expect("add");
        assert_eq!(bytes, USAGE_ACCOUNT);
        let specs = rl.runner.recorded();
        assert_eq!(specs.len(), 1);
        assert_eq!(
            specs[0].stdin.as_ref().map(Secret::expose),
            Some(secrets.as_bytes())
        );
        assert_eq!(specs[0].on_deadline, OnDeadline::Terminate);
        assert_eq!(specs[0].timeout, Duration::from_secs(60));
        assert!(specs[0].args.iter().all(|arg| !arg.contains("canary")));
    }

    #[test]
    fn update_writes_the_secrets_to_stdin_for_the_account() {
        let rl = client(FakeRunner::returning(USAGE_ACCOUNT));
        let req = UsageAccountUpdateRequest {
            id: "a1".to_string(),
            secrets: Secret::new(br#"{"management_key":"m"}"#.to_vec()),
        };
        rl.usage_account_update(&req).expect("update");
        let spec = &rl.runner.recorded()[0];
        assert_eq!(
            spec.args,
            strings(&["usage", "account", "update", "--json", "--", "a1"])
        );
        assert_eq!(
            spec.stdin.as_ref().map(Secret::expose),
            Some(&br#"{"management_key":"m"}"#[..])
        );
        assert_eq!(spec.on_deadline, OnDeadline::Terminate);
        assert_eq!(spec.timeout, Duration::from_secs(60));
    }

    #[test]
    fn a_failed_add_or_update_carries_no_stderr() {
        let crashed = output(b"", 1, "Traceback (most recent call last):\nfk-canary");
        let rl = client(FakeRunner::with_output(crashed));
        let add = rl
            .usage_account_add(&add_req("droid", "Work", r#"{"api_key":"fk-canary"}"#))
            .expect_err("add fails");
        assert_eq!(add.kind, ErrorKind::Failed);
        assert_eq!(add.exit_code, Some(1));
        assert_eq!(add.stderr_tail, None);
        let update = rl
            .usage_account_update(&UsageAccountUpdateRequest {
                id: "a1".to_string(),
                secrets: Secret::new(br#"{"api_key":"fk-canary"}"#.to_vec()),
            })
            .expect_err("update fails");
        assert_eq!(update.stderr_tail, None);
    }

    #[test]
    fn a_refused_add_is_a_document_not_an_error() {
        let rl = client(FakeRunner::returning(USAGE_REFUSED));
        assert_eq!(
            rl.usage_account_add(&add_req("openrouter", "Team", "{}"))
                .expect("refusal document"),
            USAGE_REFUSED
        );
    }

    #[test]
    fn usage_calls_expect_their_kind_and_deadline() {
        let rl = client(FakeRunner::returning(USAGE_LOCAL));
        assert_eq!(
            rl.usage_local(&local_req(None, UsageGrouping::Project))
                .expect("local"),
            USAGE_LOCAL
        );
        assert_eq!(rl.runner.recorded()[0].timeout, Duration::from_secs(120));

        let rl = client(FakeRunner::returning(USAGE_SUBSCRIPTION));
        rl.usage_subscription(&subscription_req("a1", ReportMode::Cached))
            .expect("subscription");
        assert_eq!(rl.runner.recorded()[0].timeout, Duration::from_secs(45));

        let rl = client(FakeRunner::returning(USAGE_TOKEN));
        rl.usage_token(&UsageTokenRequest {
            account: "a1".to_string(),
            mode: ReportMode::Refresh,
            report: None,
            days: None,
        })
        .expect("token");
        assert_eq!(rl.runner.recorded()[0].timeout, Duration::from_secs(90));

        let rl = client(FakeRunner::returning(USAGE_ACCOUNTS));
        rl.usage_accounts(&UsageAccountsRequest::default())
            .expect("accounts");
        assert_eq!(rl.runner.recorded()[0].timeout, Duration::from_secs(60));
        assert_eq!(rl.runner.recorded()[0].stdin, None);

        let rl = client(FakeRunner::returning(USAGE_ACCOUNT));
        rl.usage_account_remove(&UsageAccountRequest {
            id: "a1".to_string(),
        })
        .expect("remove");
        rl.usage_account_unhide(&UsageAccountRequest {
            id: "a1".to_string(),
        })
        .expect("unhide");
        assert_eq!(rl.runner.recorded()[0].timeout, Duration::from_secs(60));
        assert_eq!(rl.runner.recorded()[1].timeout, Duration::from_secs(60));

        let rl = client(FakeRunner::returning(USAGE_SUBSCRIPTION));
        let error = rl
            .usage_token(&UsageTokenRequest {
                account: "a1".to_string(),
                mode: ReportMode::Cached,
                report: None,
                days: None,
            })
            .expect_err("wrong kind");
        assert_eq!(error.message, "expected a token document, got subscription");
    }

    #[test]
    fn an_unreadable_account_list_is_an_rl_error() {
        let corrupt =
            br#"{"version": 1, "kind": "error", "message": "the account list is unreadable"}"#;
        let rl = client(FakeRunner::returning(corrupt));
        let error = rl
            .usage_accounts(&UsageAccountsRequest::default())
            .expect_err("error document");
        assert_eq!(error.kind, ErrorKind::RlError);
        assert_eq!(error.message, "the account list is unreadable");
    }

    #[test]
    fn an_rl_without_the_usage_commands_is_too_old() {
        let usage = "usage: rl usage [-h] [--source {claude,codex}] [--json]\n";
        for stderr in [
            format!("{usage}rl usage: error: unrecognized arguments: local"),
            format!("{usage}rl usage: error: unrecognized arguments: account list"),
            format!(
                "{usage}rl usage: error: unrecognized arguments: subscription --account=a1 --cached"
            ),
            format!("{usage}rl usage subscription: error: unrecognized arguments: --account=a1"),
            format!(
                "{usage}rl usage local: error: argument --by: invalid choice: 'source' (choose from 'day', 'model', 'project')"
            ),
        ] {
            let error =
                parse_document(output(b"", 2, &stderr), "usage_local").expect_err("too old");
            assert_eq!(error.kind, ErrorKind::RlTooOld, "{stderr:?}");
        }
    }

    #[test]
    fn a_local_report_without_a_kind_comes_from_an_rl_that_is_too_old() {
        let legacy = br#"{"since": "2026-11-23", "until": null, "sources": ["claude"], "total_tokens": 0, "total_cost": null, "cost_partial": false, "by": "project", "per_day": {}, "rows": []}"#;
        let rl = client(FakeRunner::returning(legacy));
        let error = rl
            .usage_local(&local_req(Some("2026-11-23"), UsageGrouping::Project))
            .expect_err("legacy document");
        assert_eq!(error.kind, ErrorKind::RlTooOld);
    }

    #[test]
    fn an_object_without_a_kind_from_another_command_is_bad_output() {
        for kind in ["list", "subscription", "usage_accounts"] {
            let error =
                parse_document(output(br#"{"rows": []}"#, 0, ""), kind).expect_err("no kind");
            assert_eq!(error.kind, ErrorKind::BadOutput, "{kind}");
            assert_eq!(error.message, format!("no {kind} response came back"));
        }
    }

    #[test]
    fn a_failed_local_report_without_a_kind_keeps_its_exit_code() {
        let error = parse_document(output(br#"{"rows": []}"#, 1, "boom"), USAGE_LOCAL_KIND)
            .expect_err("failed");
        assert_eq!(error.kind, ErrorKind::Failed);
        assert_eq!(error.message, "it exited with code 1");
    }

    #[test]
    fn other_usage_argument_errors_are_failures() {
        for stderr in [
            "rl usage local: error: unrecognized arguments: --bogus",
            "rl usage token: error: --days applies only to the activity report",
            "rl usagex: error: invalid choice: 'x'",
        ] {
            let error = parse_document(output(b"", 2, stderr), "token").expect_err("usage error");
            assert_eq!(error.kind, ErrorKind::Failed, "{stderr:?}");
        }
    }
}
