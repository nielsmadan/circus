use circus_lib::config::Resolved;
use circus_lib::contract::{DecideRequest, DecisionAction, HandoffRequest, TailsRequest};
use circus_lib::contract::{
    ReportMode, TokenReport, UsageAccountAddRequest, UsageAccountRequest,
    UsageAccountUpdateRequest, UsageAccountsRequest, UsageGrouping, UsageLocalRequest,
    UsageSubscriptionRequest, UsageTokenRequest,
};
use circus_lib::contract::{RlSource, ShellProbeState};
use circus_lib::process::SystemRunner;
use circus_lib::rl::RlClient;
use circus_lib::secret::Secret;
use circus_lib::setup;
use serde_json::Value;

fn sandbox_client() -> (RlClient<SystemRunner>, String) {
    let rl = std::env::var("CIRCUS_RL").expect("CIRCUS_RL must be set; run `just smoke-sandbox`");
    let command = shlex::split(&rl).expect("CIRCUS_RL must be shell words");
    let world = std::env::var("CIRCUS_WORLD_ROOT")
        .ok()
        .filter(|w| !w.is_empty())
        .expect("CIRCUS_WORLD_ROOT must be set; run `just smoke-sandbox`");
    let client = RlClient::new(
        SystemRunner,
        command,
        std::env::var("PATH").ok(),
        "rl not found".to_string(),
    );
    (client, world)
}

fn json(bytes: &[u8]) -> Value {
    serde_json::from_slice(bytes).expect("valid JSON")
}

fn sessions(list: &Value) -> Vec<Value> {
    list["sessions"].as_array().expect("sessions array").clone()
}

fn row_ids(list: &Value, key: &str) -> Vec<String> {
    list[key]
        .as_array()
        .unwrap_or_else(|| panic!("{key} array"))
        .iter()
        .map(|row| text(row, "id"))
        .collect()
}

fn text(value: &Value, key: &str) -> String {
    value[key]
        .as_str()
        .unwrap_or_else(|| panic!("{key} is a string"))
        .to_string()
}

#[test]
#[ignore = "needs the synthetic world; run by `just smoke-sandbox`"]
fn rl_json_contract_against_the_sandbox_world() {
    let (rl, world) = sandbox_client();

    let command = shlex::split(&std::env::var("CIRCUS_RL").expect("CIRCUS_RL")).expect("words");
    let resolved = Resolved {
        command,
        source: RlSource::Env,
        path_env: std::env::var("PATH").ok(),
        probe: ShellProbeState::Skipped,
    };
    let installed = setup::installed_version(&SystemRunner, &resolved).expect("rl --version");
    let minimum = setup::parse_version(&setup::manifest().minimum).expect("minimum");
    assert!(installed >= minimum, "{installed:?} is below {minimum:?}");

    let first = json(&rl.list().expect("first list"));
    let registry = text(&first, "registry");
    assert!(
        registry.starts_with(&format!("{world}/")),
        "registry {registry} is outside the world {world}; refusing to write"
    );

    assert_eq!(first["scan"], Value::Null);

    let scanned = json(&rl.scan().expect("scan"));
    assert_eq!(scanned["kind"], "list");
    let summary = &scanned["scan"];
    assert!(summary["scanned_at"].is_string(), "{summary}");
    assert!(summary["added"].is_u64(), "{summary}");
    assert!(summary["removed"].is_u64(), "{summary}");
    assert!(summary["unavailable_sources"].is_array(), "{summary}");

    let rows = sessions(&json(&rl.list().expect("list after scan")));
    assert!(!rows.is_empty(), "the world has sessions");
    assert_eq!(
        rows.iter().map(|row| text(row, "id")).collect::<Vec<_>>(),
        sessions(&scanned)
            .iter()
            .map(|row| text(row, "id"))
            .collect::<Vec<_>>()
    );

    let listed = json(&rl.list().expect("list for the home block"));
    let project_key = text(&listed["home"]["projects"][0], "key");
    let agent = text(&listed["agents"][0], "source");
    let handoff = json(
        &rl.handoff_preview(&HandoffRequest {
            project_key: project_key.clone(),
            agent: agent.clone(),
        })
        .expect("handoff dry run"),
    );
    assert_eq!(handoff["kind"], "handoff", "{handoff}");
    assert_eq!(
        handoff["project_key"],
        Value::String(project_key),
        "{handoff}"
    );
    assert!(
        matches!(handoff["status"].as_str(), Some("ok" | "refused")),
        "{handoff}"
    );

    let pair: Vec<&Value> = rows.iter().take(2).collect();
    let ids: Vec<String> = pair.iter().map(|row| text(row, "id")).collect();
    let tails = json(
        &rl.tails(&TailsRequest {
            ids: ids.clone(),
            max_chars: 50_000,
        })
        .expect("tails"),
    );
    assert_eq!(tails["kind"], "tails");
    let items = tails["items"].as_array().expect("items");
    assert_eq!(
        items
            .iter()
            .map(|item| text(item, "id"))
            .collect::<Vec<_>>(),
        ids
    );
    for (item, row) in items.iter().zip(&pair) {
        assert_eq!(item["unavailable"], Value::Null, "{item}");
        assert_eq!(item["mtime"], row["mtime"]);
    }

    let idle: Vec<&Value> = rows
        .iter()
        .filter(|row| row["running"] == Value::Bool(false))
        .collect();
    let target = idle.first().expect("a non-running row");
    let id = text(target, "id");
    let mtime = text(target, "mtime");

    let archive = json(
        &rl.decide(&DecideRequest {
            action: DecisionAction::Archive,
            id: id.clone(),
            mtime: mtime.clone(),
            fingerprint: None,
            until: None,
        })
        .expect("archive outcome"),
    );
    assert_eq!(archive["status"], "refused", "{archive}");
    assert_eq!(
        archive["reason"],
        "changed since you looked: no fingerprint, rescan"
    );

    let keep_going = json(
        &rl.decide(&DecideRequest {
            action: DecisionAction::KeepGoing,
            id: id.clone(),
            mtime,
            fingerprint: None,
            until: None,
        })
        .expect("keep_going outcome"),
    );
    assert_eq!(keep_going["status"], "ok", "{keep_going}");

    let after = sessions(&json(&rl.list().expect("list after keep_going")));
    assert_eq!(after.len(), rows.len() - 1);
    assert!(
        after
            .iter()
            .all(|row| row["id"] != Value::String(id.clone()))
    );

    let other = idle.get(1).expect("a second non-running row");
    let other_id = text(other, "id");
    let decide = |action| {
        json(
            &rl.decide(&DecideRequest {
                action,
                id: other_id.clone(),
                mtime: text(other, "mtime"),
                fingerprint: None,
                until: None,
            })
            .expect("outcome"),
        )
    };

    let keep = decide(DecisionAction::Keep);
    assert_eq!(keep["status"], "ok", "{keep}");
    let kept = json(&rl.list().expect("list after keep"));
    assert!(row_ids(&kept, "kept").contains(&other_id), "{kept}");
    assert!(!row_ids(&kept, "sessions").contains(&other_id));

    let unkeep = decide(DecisionAction::Unkeep);
    assert_eq!(unkeep["status"], "ok", "{unkeep}");
    assert_eq!(unkeep["action"], "unkeep", "{unkeep}");
    assert_eq!(unkeep["wrote"], true, "{unkeep}");
    let unkept = json(&rl.list().expect("list after unkeep"));
    assert!(row_ids(&unkept, "sessions").contains(&other_id), "{unkept}");
    assert!(!row_ids(&unkept, "kept").contains(&other_id));

    let again = decide(DecisionAction::Unkeep);
    assert_eq!(again["status"], "ok", "{again}");
    assert_eq!(again["wrote"], false, "{again}");

    let snooze = json(
        &rl.decide(&DecideRequest {
            action: DecisionAction::Snooze,
            id: other_id.clone(),
            mtime: text(other, "mtime"),
            fingerprint: None,
            until: Some("2099-01-01T00:00:00.000Z".to_string()),
        })
        .expect("snooze outcome"),
    );
    assert_eq!(snooze["status"], "ok", "{snooze}");
    let snoozed = json(&rl.list().expect("list after snooze"));
    assert!(
        row_ids(&snoozed, "snoozed").contains(&other_id),
        "{snoozed}"
    );
    assert!(!row_ids(&snoozed, "sessions").contains(&other_id));

    let wake = decide(DecisionAction::Wake);
    assert_eq!(wake["status"], "ok", "{wake}");
    assert_eq!(wake["action"], "wake", "{wake}");
    assert_eq!(wake["wrote"], true, "{wake}");
    let woken = json(&rl.list().expect("list after wake"));
    assert!(row_ids(&woken, "sessions").contains(&other_id), "{woken}");
    assert!(!row_ids(&woken, "snoozed").contains(&other_id));

    let rewake = decide(DecisionAction::Wake);
    assert_eq!(rewake["status"], "ok", "{rewake}");
    assert_eq!(rewake["wrote"], false, "{rewake}");
}

fn accounts(rl: &RlClient<SystemRunner>, all: bool) -> Vec<Value> {
    let listed = json(
        &rl.usage_accounts(&UsageAccountsRequest { all })
            .expect("account list"),
    );
    assert_eq!(listed["kind"], "usage_accounts", "{listed}");
    listed["accounts"].as_array().expect("accounts").clone()
}

fn account_with(accounts: &[Value], provider: &str, origin: &str) -> Value {
    accounts
        .iter()
        .find(|account| account["provider"] == provider && account["origin"] == origin)
        .unwrap_or_else(|| panic!("a {origin} {provider} account in {accounts:?}"))
        .clone()
}

fn secrets(json: &str) -> Secret {
    serde_json::from_str(json).expect("secret fields")
}

#[test]
#[ignore = "needs the synthetic world; run by `just smoke-sandbox`"]
fn usage_json_contract_against_the_sandbox_world() {
    let (rl, world) = sandbox_client();
    let secret_file = std::env::var("RINGLEADER_USAGE_SECRET_FILE").unwrap_or_default();
    assert!(
        secret_file.starts_with(&format!("{world}/")),
        "the secret store {secret_file:?} is outside the world {world}; refusing to write"
    );

    let command = shlex::split(&std::env::var("CIRCUS_RL").expect("CIRCUS_RL")).expect("words");
    let resolved = Resolved {
        command,
        source: RlSource::Env,
        path_env: std::env::var("PATH").ok(),
        probe: ShellProbeState::Skipped,
    };
    assert!(setup::usage_supported(setup::installed_version(
        &SystemRunner,
        &resolved
    )));

    let local = json(
        &rl.usage_local(&UsageLocalRequest {
            since: None,
            by: UsageGrouping::Project,
        })
        .expect("local"),
    );
    assert_eq!(local["version"], 1, "{local}");
    assert_eq!(local["by"], "project", "{local}");
    assert!(local["rows"].is_array(), "{local}");
    let by_day = json(
        &rl.usage_local(&UsageLocalRequest {
            since: Some("2000-01-01".to_string()),
            by: UsageGrouping::Day,
        })
        .expect("local since"),
    );
    assert_eq!(by_day["since"], "2000-01-01", "{by_day}");
    assert_eq!(by_day["by"], "day", "{by_day}");
    let by_repo = json(
        &rl.usage_local(&UsageLocalRequest {
            since: None,
            by: UsageGrouping::Repo,
        })
        .expect("local by repo"),
    );
    assert_eq!(by_repo["by"], "repo", "{by_repo}");
    assert!(by_repo["rows"].is_array(), "{by_repo}");

    let listed = accounts(&rl, false);
    let claude = account_with(&listed, "claude", "detected");
    let team = account_with(&listed, "openrouter", "added");
    assert_eq!(claude["credential"], "claude_profile", "{claude}");
    assert_eq!(team["label"], "Team key", "{team}");
    let claude_id = text(&claude, "id");
    let team_id = text(&team, "id");

    let subscription = json(
        &rl.usage_subscription(&UsageSubscriptionRequest {
            account: claude_id.clone(),
            mode: ReportMode::Cached,
        })
        .expect("subscription"),
    );
    assert_eq!(subscription["diagnostic"], Value::Null, "{subscription}");
    let result = &subscription["results"][0];
    assert_eq!(result["status"], "ok", "{subscription}");
    assert_eq!(result["account"]["id"], Value::String(claude_id.clone()));
    assert!(result["data"]["windows"].is_array(), "{subscription}");

    let token = json(
        &rl.usage_token(&UsageTokenRequest {
            account: team_id.clone(),
            mode: ReportMode::Cached,
            report: Some(TokenReport::All),
            days: None,
        })
        .expect("token"),
    );
    let statuses: Vec<(String, String)> = token["results"]
        .as_array()
        .expect("results")
        .iter()
        .map(|result| (text(result, "scope"), text(result, "status")))
        .collect();
    assert_eq!(
        statuses,
        [("key", "ok"), ("activity", "uncached"), ("credits", "ok")]
            .map(|(scope, status)| (scope.to_string(), status.to_string()))
            .to_vec(),
        "{token}"
    );

    let wrong_scope = json(
        &rl.usage_subscription(&UsageSubscriptionRequest {
            account: team_id.clone(),
            mode: ReportMode::Cached,
        })
        .expect("wrong scope"),
    );
    assert_eq!(
        wrong_scope["diagnostic"]["code"], "wrong_scope",
        "{wrong_scope}"
    );
    assert_eq!(wrong_scope["results"], serde_json::json!([]));

    let added = json(
        &rl.usage_account_add(&UsageAccountAddRequest {
            provider: "droid".to_string(),
            label: "Smoke".to_string(),
            secrets: secrets(r#"{"api_key":"fk-smoke-world-1"}"#),
        })
        .expect("add"),
    );
    assert_eq!(added["status"], "ok", "{added}");
    assert_eq!(added["account"]["provider"], "droid", "{added}");
    assert_eq!(added["account"]["origin"], "added", "{added}");
    let droid_id = text(&added["account"], "id");
    assert!(!added.to_string().contains("fk-smoke-world"), "{added}");

    let duplicate = json(
        &rl.usage_account_add(&UsageAccountAddRequest {
            provider: "droid".to_string(),
            label: "smoke".to_string(),
            secrets: secrets(r#"{"api_key":"fk-smoke-world-2"}"#),
        })
        .expect("duplicate add"),
    );
    assert_eq!(duplicate["status"], "refused", "{duplicate}");
    assert_eq!(duplicate["code"], "duplicate_label", "{duplicate}");

    let updated = json(
        &rl.usage_account_update(&UsageAccountUpdateRequest {
            id: droid_id.clone(),
            secrets: secrets(r#"{"api_key":"fk-smoke-world-3"}"#),
        })
        .expect("update"),
    );
    assert_eq!(updated["status"], "ok", "{updated}");
    assert_eq!(updated["account"]["id"], Value::String(droid_id.clone()));

    let not_updatable = json(
        &rl.usage_account_update(&UsageAccountUpdateRequest {
            id: claude_id.clone(),
            secrets: secrets(r#"{"api_key":"fk-smoke-world-4"}"#),
        })
        .expect("update detected"),
    );
    assert_eq!(not_updatable["code"], "not_updatable", "{not_updatable}");

    let removed = json(
        &rl.usage_account_remove(&UsageAccountRequest {
            id: droid_id.clone(),
        })
        .expect("remove"),
    );
    assert_eq!(removed["status"], "ok", "{removed}");
    let ids: Vec<String> = accounts(&rl, true)
        .iter()
        .map(|account| text(account, "id"))
        .collect();
    assert!(!ids.contains(&droid_id), "{ids:?}");

    let unknown = json(
        &rl.usage_account_remove(&UsageAccountRequest { id: droid_id })
            .expect("remove again"),
    );
    assert_eq!(unknown["code"], "unknown_account", "{unknown}");

    let initial_visible: Vec<String> = listed.iter().map(|account| text(account, "id")).collect();
    let hidden = json(
        &rl.usage_account_remove(&UsageAccountRequest {
            id: claude_id.clone(),
        })
        .expect("hide"),
    );
    assert_eq!(hidden["status"], "ok", "{hidden}");
    assert_eq!(hidden["account"]["hidden"], true, "{hidden}");
    let visible: Vec<String> = accounts(&rl, false)
        .iter()
        .map(|account| text(account, "id"))
        .collect();
    let expected_hidden: Vec<String> = initial_visible
        .iter()
        .filter(|id| *id != &claude_id)
        .cloned()
        .collect();
    assert_eq!(visible, expected_hidden, "{visible:?}");
    let with_hidden = accounts(&rl, true);
    assert_eq!(
        account_with(&with_hidden, "claude", "detected")["hidden"],
        true
    );

    let unhidden = json(
        &rl.usage_account_unhide(&UsageAccountRequest {
            id: claude_id.clone(),
        })
        .expect("unhide"),
    );
    assert_eq!(unhidden["status"], "ok", "{unhidden}");
    assert_eq!(unhidden["account"]["hidden"], false, "{unhidden}");
    let restored: Vec<String> = accounts(&rl, false)
        .iter()
        .map(|account| text(account, "id"))
        .collect();
    assert_eq!(restored, initial_visible, "{restored:?}");
}
