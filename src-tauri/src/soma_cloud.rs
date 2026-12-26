//! Isolated COTEK workspace. The WebView gets a local handle, never a bearer,
//! provider token, project key, DB URL, or arbitrary HTTP client.
use crate::snapshot_store::{read_checkpoint, save_checkpoint, Checkpoint};
use reqwest::{redirect::Policy, Client, StatusCode};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    fs,
    io::Write,
    path::{Path, PathBuf},
    time::Duration,
};
use tauri::{AppHandle, State};
use tokio::sync::Mutex;
use uuid::Uuid;

const EXPIRED: &str = "expired";
const OFFLINE: &str = "unavailable";
const LOCAL: &str = "storage";
const PROJECT: Option<&str> = option_env!("COTEK_SOMA_PROJECT_REF");

// Compiled out of physical devices, releases, Android and Windows. The reserved
// test target can only talk to the ephemeral TLS fixture on the simulator host.
#[cfg(all(target_os = "ios", target_abi = "sim", debug_assertions))]
const SIMULATOR: &str = "somaofflinebuildtest";

#[derive(Default)]
pub struct Cloud(Mutex<Option<Session>>);

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Profile {
    account: Uuid,
    login: String,
    email: Option<String>,
    email_verified: bool,
    nonce: Uuid,
    expires: String,
}

#[derive(Clone)]
struct Session {
    profile: Profile,
    installation: Uuid,
    token: String,
    client: Client,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Grant {
    account: Uuid,
    email: Option<String>,
    email_verified: Option<bool>,
    expires: String,
    token: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct LinkedEmail {
    account: Uuid,
    email: String,
    email_verified: bool,
}

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "camelCase", deny_unknown_fields)]
pub enum Operation {
    Changes { cursor: u64 },
    Save { command: Value },
}

fn root(profile: &Path) -> Result<PathBuf, &'static str> {
    Ok(profile.join("soma-v1").join(PROJECT.ok_or("disabled")?))
}

// An installation is specific to the native profile and edition, independent
// of legacy guest IDs and old synchronization credentials.
fn installation_id(directory: &Path) -> Result<Uuid, &'static str> {
    let file = directory.join("installation");
    if !file.exists() {
        fs::create_dir_all(directory).map_err(|_| LOCAL)?;
        let mut tmp = tempfile::NamedTempFile::new_in(directory).map_err(|_| LOCAL)?;
        write!(tmp, "{}", Uuid::new_v4()).map_err(|_| LOCAL)?;
        tmp.as_file().sync_all().map_err(|_| LOCAL)?;
        if let Err(error) = tmp.persist_noclobber(&file) {
            if error.error.kind() != std::io::ErrorKind::AlreadyExists {
                return Err(LOCAL);
            }
        }
    }
    let text = fs::read_to_string(file).map_err(|_| LOCAL)?;
    Uuid::parse_str(text.trim()).map_err(|_| LOCAL)
}

async fn post(
    client: &Client,
    route: &'static str,
    payload: Value,
    token: Option<&str>,
) -> Result<Value, &'static str> {
    let project = PROJECT.ok_or("disabled")?;
    let url = format!("https://{project}.supabase.co/functions/v1/soma-cotek/v1/{route}");
    #[cfg(all(target_os = "ios", target_abi = "sim", debug_assertions))]
    let url = if project == SIMULATOR {
        format!("https://127.0.0.1:17685/functions/v1/soma-cotek/v1/{route}")
    } else {
        url
    };
    let mut request = client.post(url).json(&payload);
    if let Some(secret) = token {
        request = request.bearer_auth(secret);
    }
    let response = request.send().await.map_err(|_| OFFLINE)?;
    let status = response.status();
    if status == StatusCode::OK {
        return response.json::<Value>().await.map_err(|_| OFFLINE);
    }
    // Email verification and expired sessions share a status. Only return
    // recognized error labels to the WebView, never a provider's response.
    let reason = match status {
        StatusCode::UNAUTHORIZED
        | StatusCode::FORBIDDEN
        | StatusCode::CONFLICT
        | StatusCode::SERVICE_UNAVAILABLE => error_body(response).await,
        _ => None,
    };
    Err(match (status, reason.as_deref()) {
        (StatusCode::UNAUTHORIZED, Some("invitation")) => "invitation",
        (StatusCode::UNAUTHORIZED, Some("verification")) => "verification",
        (StatusCode::UNAUTHORIZED, Some("credentials")) => "credentials",
        (StatusCode::UNAUTHORIZED, _) if token.is_some() => EXPIRED,
        (StatusCode::UNAUTHORIZED, _) if route == "accounts" => "verification",
        (StatusCode::UNAUTHORIZED, _) => "credentials",
        (StatusCode::FORBIDDEN, Some("signup_closed")) => "signup_closed",
        (StatusCode::CONFLICT, Some("login_taken")) => "login_taken",
        (StatusCode::CONFLICT, Some("email_taken")) => "email_taken",
        (StatusCode::CONFLICT, Some("already_verified")) => "already_verified",
        (StatusCode::CONFLICT, _) => "conflict",
        (StatusCode::SERVICE_UNAVAILABLE, Some("mail_unavailable")) => "mail_unavailable",
        (StatusCode::SERVICE_UNAVAILABLE, Some("provider")) => "provider",
        (StatusCode::TOO_MANY_REQUESTS, _) => "slow_down",
        (StatusCode::BAD_REQUEST | StatusCode::PAYLOAD_TOO_LARGE, _) => "invalid",
        _ => OFFLINE,
    })
}

async fn error_body(mut response: reqwest::Response) -> Option<String> {
    #[derive(Deserialize)]
    struct ErrorBody {
        error: String,
    }
    let mut body = Vec::new();
    while let Some(chunk) = response.chunk().await.ok()? {
        if body.len() + chunk.len() > 512 {
            return None;
        }
        body.extend_from_slice(&chunk);
    }
    Some(serde_json::from_slice::<ErrorBody>(&body).ok()?.error)
}

fn http_client() -> Result<Client, &'static str> {
    let client = Client::builder();
    #[cfg(all(target_os = "ios", target_abi = "sim", debug_assertions))]
    let client = if PROJECT == Some(SIMULATOR) {
        let pem = option_env!("TAURI_COTEK_SIMULATOR_CA").ok_or("disabled")?;
        let ca = reqwest::Certificate::from_pem(pem.as_bytes()).map_err(|_| "disabled")?;
        client
            .tls_built_in_root_certs(false)
            .add_root_certificate(ca)
    } else {
        client
    };
    client
        .https_only(true)
        .no_proxy()
        .redirect(Policy::none())
        .timeout(Duration::from_secs(25))
        .build()
        .map_err(|_| OFFLINE)
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct EmailChallenge {
    challenge: String,
    expires_in: u32,
}

impl Cloud {
    async fn start(
        &self,
        app: &AppHandle,
        login: String,
        route: &'static str,
        mut payload: Value,
    ) -> Result<Profile, &'static str> {
        let mut active = self.0.lock().await;
        if active.is_some() {
            return Err("signed_in");
        }
        let directory = root(&crate::profile_dir(app).map_err(|_| LOCAL)?)?;
        let installation = installation_id(&directory)?;
        payload["installation"] = installation.to_string().into();
        let client = http_client()?;
        let grant: Grant = serde_json::from_value(post(&client, route, payload, None).await?)
            .map_err(|_| OFFLINE)?;
        if grant.token.len() != 64 || !grant.token.bytes().all(|b| b.is_ascii_hexdigit()) {
            return Err(OFFLINE);
        }
        // Older servers return no email state. A successful email login then
        // establishes a verified address, while an ID login alone never does.
        let email_login = route != "accounts/invite" && login.contains('@');
        let profile = Profile {
            account: grant.account,
            email: grant.email.or_else(|| email_login.then(|| login.clone())),
            email_verified: grant.email_verified.unwrap_or(email_login),
            login,
            nonce: Uuid::new_v4(),
            expires: grant.expires,
        };
        *active = Some(Session {
            profile: profile.clone(),
            installation,
            token: grant.token,
            client,
        });
        Ok(profile)
    }
}

impl Session {
    async fn sync(&self, operation: Operation) -> Result<Value, &'static str> {
        let (route, payload) = match operation {
            Operation::Changes { cursor } => (
                "cotek/changes",
                json!({"installation":self.installation,"cursor":cursor}),
            ),
            Operation::Save { command } => (
                "cotek/save",
                json!({"installation":self.installation,"command":command}),
            ),
        };
        post(&self.client, route, payload, Some(&self.token)).await
    }

    async fn end(&self, all: bool) -> Result<(), &'static str> {
        let route = if all {
            "sessions/revoke-all"
        } else {
            "sessions/end"
        };
        match post(
            &self.client,
            route,
            json!({"installation":self.installation}),
            Some(&self.token),
        )
        .await
        {
            Ok(_) => Ok(()),
            Err(EXPIRED) if !all => Ok(()),
            Err(e) => Err(e),
        }
    }
}

impl Cloud {
    async fn current(&self, nonce: Uuid) -> Result<Session, &'static str> {
        self.0
            .lock()
            .await
            .as_ref()
            .filter(|s| s.profile.nonce == nonce)
            .cloned()
            .ok_or(EXPIRED)
    }

    async fn directory(&self, app: &AppHandle, nonce: Uuid) -> Result<PathBuf, &'static str> {
        let session = self.current(nonce).await?;
        let profile = crate::profile_dir(app).map_err(|_| LOCAL)?;
        Ok(root(&profile)?.join(session.profile.account.to_string()))
    }
}

#[tauri::command]
pub async fn soma_cloud_profile(state: State<'_, Cloud>) -> Result<Option<Profile>, &'static str> {
    PROJECT.ok_or("disabled")?;
    Ok(state.0.lock().await.as_ref().map(|s| s.profile.clone()))
}

/// Which kinds of new account the server accepts now. Older servers do not
/// know this route. The WebView then offers invitations only.
#[derive(Serialize, Deserialize)]
pub struct SignupOptions {
    invite: bool,
    email: bool,
}

#[tauri::command]
pub async fn soma_cloud_options(app: AppHandle) -> Result<SignupOptions, &'static str> {
    let directory = root(&crate::profile_dir(&app).map_err(|_| LOCAL)?)?;
    let installation = installation_id(&directory)?;
    let result = post(
        &http_client()?,
        "accounts/options",
        json!({"installation":installation}),
        None,
    )
    .await?;
    serde_json::from_value(result).map_err(|_| OFFLINE)
}

#[tauri::command]
pub async fn soma_cloud_request_code(
    state: State<'_, Cloud>,
    app: AppHandle,
    email: String,
) -> Result<EmailChallenge, &'static str> {
    let active = state.0.lock().await;
    if active.is_some() {
        return Err("signed_in");
    }
    let directory = root(&crate::profile_dir(&app).map_err(|_| LOCAL)?)?;
    let installation = installation_id(&directory)?;
    let result = post(
        &http_client()?,
        "accounts/request",
        json!({"installation":installation,"email":email}),
        None,
    )
    .await?;
    parse_challenge(result)
}

fn parse_challenge(result: Value) -> Result<EmailChallenge, &'static str> {
    let response: EmailChallenge = serde_json::from_value(result).map_err(|_| OFFLINE)?;
    if response.challenge.len() != 64
        || !response.challenge.bytes().all(|b| b.is_ascii_hexdigit())
        || !(1..=600).contains(&response.expires_in)
    {
        return Err(OFFLINE);
    }
    Ok(response)
}

#[tauri::command]
pub async fn soma_cloud_login(
    state: State<'_, Cloud>,
    app: AppHandle,
    login: String,
    password: String,
    code: Option<String>,
    challenge: Option<String>,
) -> Result<Profile, &'static str> {
    let (route, payload) = match (code, challenge) {
        (Some(code), Some(challenge)) if login.contains('@') => (
            "accounts",
            json!({"email":login,"password":password,"code":code,"challenge":challenge}),
        ),
        (None, None) if login.contains('@') => {
            ("sessions", json!({"email":login,"password":password}))
        }
        (None, None) => ("sessions", json!({"login":login,"password":password})),
        _ => return Err("invalid"),
    };
    state.start(&app, login, route, payload).await
}

#[tauri::command]
pub async fn soma_cloud_invite(
    state: State<'_, Cloud>,
    app: AppHandle,
    login: String,
    password: String,
    invite: String,
    email: Option<String>,
) -> Result<Profile, &'static str> {
    let payload = json!({"login":login,"password":password,"invite":invite,"email":email});
    state.start(&app, login, "accounts/invite", payload).await
}

#[tauri::command]
pub async fn soma_cloud_request_link(
    state: State<'_, Cloud>,
    nonce: Uuid,
    email: String,
) -> Result<EmailChallenge, &'static str> {
    let session = state.current(nonce).await?;
    let result = post(
        &session.client,
        "me/email/request",
        json!({"installation":session.installation,"email":email}),
        Some(&session.token),
    )
    .await?;
    state.current(nonce).await?;
    parse_challenge(result)
}

#[tauri::command]
pub async fn soma_cloud_confirm_link(
    state: State<'_, Cloud>,
    nonce: Uuid,
    email: String,
    challenge: String,
    code: String,
) -> Result<Profile, &'static str> {
    let session = state.current(nonce).await?;
    let result = post(
        &session.client,
        "me/email/confirm",
        json!({"installation":session.installation,"email":email,"challenge":challenge,"code":code}),
        Some(&session.token),
    )
    .await?;
    let linked: LinkedEmail = serde_json::from_value(result).map_err(|_| OFFLINE)?;
    if !linked.email_verified || !linked.email.eq_ignore_ascii_case(email.trim()) {
        return Err(OFFLINE);
    }
    let mut active = state.0.lock().await;
    let profile = &mut active
        .as_mut()
        .filter(|s| s.profile.nonce == nonce && s.profile.account == linked.account)
        .ok_or(EXPIRED)?
        .profile;
    profile.email = Some(linked.email);
    profile.email_verified = true;
    Ok(profile.clone())
}

#[tauri::command]
pub async fn soma_cloud_sync(
    state: State<'_, Cloud>,
    nonce: Uuid,
    operation: Operation,
) -> Result<Value, &'static str> {
    let session = state.current(nonce).await?;
    let result = session.sync(operation).await;
    // A response belonging to a closed or replaced account must be discarded.
    state.current(nonce).await?;
    result
}

#[tauri::command]
pub async fn soma_cloud_logout(
    state: State<'_, Cloud>,
    nonce: Uuid,
    all: bool,
) -> Result<(), &'static str> {
    let session = {
        let mut active = state.0.lock().await;
        if active.as_ref().map(|s| s.profile.nonce) != Some(nonce) {
            return Err(EXPIRED);
        }
        active.take().ok_or(EXPIRED)?
    };
    session.end(all).await
}

#[tauri::command]
pub async fn soma_cloud_load(
    state: State<'_, Cloud>,
    app: AppHandle,
    nonce: Uuid,
) -> Result<Option<Checkpoint>, &'static str> {
    let directory = state.directory(&app, nonce).await?;
    let result = tauri::async_runtime::spawn_blocking(move || read_checkpoint(&directory))
        .await
        .map_err(|_| LOCAL)?
        .map_err(|_| LOCAL)?;
    state.current(nonce).await?;
    Ok(result)
}

#[tauri::command]
pub async fn soma_cloud_save(
    state: State<'_, Cloud>,
    app: AppHandle,
    nonce: Uuid,
    expected_revision: u64,
    snapshot: Value,
) -> Result<u64, &'static str> {
    let directory = state.directory(&app, nonce).await?;
    let result = tauri::async_runtime::spawn_blocking(move || {
        save_checkpoint(&directory, expected_revision, snapshot)
    })
    .await
    .map_err(|_| LOCAL)?
    .map_err(|_| LOCAL)?;
    state.current(nonce).await?;
    Ok(result)
}
