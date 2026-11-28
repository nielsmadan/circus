use tauri::State;
use tauri::ipc::Response;

use super::{blocking, in_terminal, rl_response};
use crate::AppState;
use crate::browser;
use crate::contract::{
    TerminalLaunch, UsageAccountAddRequest, UsageAccountRequest, UsageAccountUpdateRequest,
    UsageAccountsRequest, UsageLocalRequest, UsageSubscriptionRequest, UsageTokenRequest,
};
use crate::error::CircusError;
use crate::process::SystemRunner;
use crate::resume;
use crate::setup;

#[tauri::command]
pub async fn usage_supported(state: State<'_, AppState>) -> Result<bool, CircusError> {
    let resolved = std::sync::Arc::clone(&state.resolved);
    blocking(move || {
        Ok(setup::usage_supported(setup::installed_version(
            &SystemRunner,
            &resolved.wait(),
        )))
    })
    .await
}

#[tauri::command]
pub async fn rl_usage_local(
    state: State<'_, AppState>,
    request: UsageLocalRequest,
) -> Result<Response, CircusError> {
    rl_response(&state, move |rl| rl.usage_local(&request)).await
}

#[tauri::command]
pub async fn rl_usage_subscription(
    state: State<'_, AppState>,
    request: UsageSubscriptionRequest,
) -> Result<Response, CircusError> {
    rl_response(&state, move |rl| rl.usage_subscription(&request)).await
}

#[tauri::command]
pub async fn rl_usage_token(
    state: State<'_, AppState>,
    request: UsageTokenRequest,
) -> Result<Response, CircusError> {
    rl_response(&state, move |rl| rl.usage_token(&request)).await
}

#[tauri::command]
pub async fn rl_usage_accounts(
    state: State<'_, AppState>,
    request: UsageAccountsRequest,
) -> Result<Response, CircusError> {
    rl_response(&state, move |rl| rl.usage_accounts(&request)).await
}

#[tauri::command]
pub async fn rl_usage_account_add(
    state: State<'_, AppState>,
    request: UsageAccountAddRequest,
) -> Result<Response, CircusError> {
    rl_response(&state, move |rl| rl.usage_account_add(&request)).await
}

#[tauri::command]
pub async fn rl_usage_account_update(
    state: State<'_, AppState>,
    request: UsageAccountUpdateRequest,
) -> Result<Response, CircusError> {
    rl_response(&state, move |rl| rl.usage_account_update(&request)).await
}

#[tauri::command]
pub async fn rl_usage_account_remove(
    state: State<'_, AppState>,
    request: UsageAccountRequest,
) -> Result<Response, CircusError> {
    rl_response(&state, move |rl| rl.usage_account_remove(&request)).await
}

#[tauri::command]
pub async fn rl_usage_account_unhide(
    state: State<'_, AppState>,
    request: UsageAccountRequest,
) -> Result<Response, CircusError> {
    rl_response(&state, move |rl| rl.usage_account_unhide(&request)).await
}

#[tauri::command]
pub async fn launch_usage_sign_in(
    state: State<'_, AppState>,
    request: UsageAccountRequest,
) -> Result<TerminalLaunch, CircusError> {
    in_terminal(&state, move |runner, rl, terminal, dry_run| {
        resume::launch_usage_sign_in(runner, rl, &request.id, terminal, dry_run)
    })
    .await
}

#[tauri::command]
pub async fn open_url(state: State<'_, AppState>, url: String) -> Result<(), CircusError> {
    let dry_run = state.resume_dry_run;
    blocking(move || browser::open_url(&SystemRunner, &url, dry_run)).await
}
