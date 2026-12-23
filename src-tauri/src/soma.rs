//! Loopback Foundation adapter. Never mix these sessions with Supabase sync.
use reqwest::{redirect::Policy, Client, Response, StatusCode};
use serde::{Deserialize, Serialize};
use std::time::{Duration, Instant};
use tokio::sync::Mutex;

const BASE: &str = "http://127.0.0.1:58421";
const UNAVAILABLE: &str = "SOMA 개발 서버에 연결할 수 없습니다. 서버와 기기 연결을 확인하세요.";
const INVALID: &str = "SOMA 응답을 확인하지 못했습니다. 다시 로그인하세요.";

#[derive(Serialize, Deserialize, Clone)]
pub struct Profile {
    soma_user_id: String,
    display_name: String,
}

#[derive(Deserialize)]
struct Login {
    #[serde(flatten)]
    profile: Profile,
    access_token: String,
    expires_in: u64,
}

pub struct Session {
    token: String,
    owner: String,
    expires: Instant,
}

pub type Account = Mutex<Option<Session>>;

fn client() -> Result<Client, &'static str> {
    if option_env!("COTEK_SOMA_LOCAL") != Some("1") {
        return Err("이 빌드에는 개발용 로그인이 포함되지 않습니다.");
    }
    Client::builder()
        .no_proxy()
        .redirect(Policy::none())
        .timeout(Duration::from_secs(14))
        .build()
        .map_err(|_| UNAVAILABLE)
}

async fn response<T: serde::de::DeserializeOwned>(
    result: reqwest::Result<Response>,
) -> Result<T, &'static str> {
    let mut res = result.map_err(|_| UNAVAILABLE)?;
    match res.status() {
        StatusCode::OK | StatusCode::CREATED => (),
        StatusCode::UNAUTHORIZED => return Err("계정 정보가 다르거나 세션이 만료되었습니다."),
        StatusCode::CONFLICT => return Err("이미 등록된 계정입니다. 로그인하세요."),
        StatusCode::UNPROCESSABLE_ENTITY => {
            return Err("개발용 이메일, 비밀번호, 이름을 확인하세요.")
        }
        _ => return Err(UNAVAILABLE),
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = res.chunk().await.map_err(|_| INVALID)? {
        if bytes.len() + chunk.len() > 4096 {
            return Err(INVALID);
        }
        bytes.extend_from_slice(&chunk);
    }
    serde_json::from_slice(&bytes).map_err(|_| INVALID)
}

async fn login(
    email: String,
    password: String,
    display_name: Option<String>,
) -> Result<(Session, Profile), &'static str> {
    let client = client()?;
    let email = email.trim().to_ascii_lowercase();
    if !email.ends_with("@example.test") || !(12..=72).contains(&password.len()) {
        return Err("@example.test 계정과 개발 전용 비밀번호를 사용하세요.");
    }
    let credentials = serde_json::json!({"email":email, "password":password});
    let mut created = None;
    if let Some(name) = display_name {
        let mut signup = credentials.clone();
        signup["display_name"] = name.trim().into();
        let owner: serde_json::Value = response(
            client
                .post(format!("{BASE}/v1/accounts"))
                .json(&signup)
                .send()
                .await,
        )
        .await?;
        created = Some(owner["soma_user_id"].as_str().ok_or(INVALID)?.to_owned());
    }
    let started = Instant::now();
    let pair: Login = response(
        client
            .post(format!("{BASE}/dev/cotek/sessions"))
            .json(&credentials)
            .send()
            .await,
    )
    .await?;
    if pair.access_token.len() != 43
        || !(1..=900).contains(&pair.expires_in)
        || pair.profile.soma_user_id.is_empty()
        || created.is_some_and(|id| id != pair.profile.soma_user_id)
    {
        return Err(INVALID);
    }
    Ok((
        Session {
            token: pair.access_token,
            owner: pair.profile.soma_user_id.clone(),
            expires: started + Duration::from_secs(pair.expires_in),
        },
        pair.profile,
    ))
}

async fn read_profile(session: &Session) -> Result<Profile, &'static str> {
    let profile: Profile = response(
        client()?
            .get(format!("{BASE}/dev/cotek/me"))
            .bearer_auth(&session.token)
            .send()
            .await,
    )
    .await?;
    if profile.soma_user_id != session.owner {
        return Err(INVALID);
    }
    Ok(profile)
}

async fn logout(session: Session) -> Result<(), &'static str> {
    let result = client()?
        .delete(format!("{BASE}/dev/cotek/sessions/current"))
        .bearer_auth(session.token)
        .send()
        .await;
    match result.map(|res| res.status()) {
        Ok(StatusCode::NO_CONTENT | StatusCode::UNAUTHORIZED) => Ok(()),
        _ => Err("이 기기에서는 로그아웃했습니다. 서버 세션은 최대 15분 뒤 만료됩니다."),
    }
}

#[tauri::command]
pub async fn soma_login(
    state: tauri::State<'_, Account>,
    email: String,
    password: String,
    display_name: Option<String>,
) -> Result<Profile, &'static str> {
    let mut current = state.lock().await;
    if current.as_ref().is_some_and(|s| s.expires > Instant::now()) {
        return Err("다른 계정으로 전환하려면 먼저 로그아웃하세요.");
    }
    let (session, profile) = login(email, password, display_name).await?;
    *current = Some(session);
    Ok(profile)
}

#[tauri::command]
pub async fn soma_profile(
    state: tauri::State<'_, Account>,
) -> Result<Option<Profile>, &'static str> {
    let mut current = state.lock().await;
    let Some(session) = current.as_ref() else {
        return Ok(None);
    };
    if session.expires <= Instant::now() {
        *current = None;
        return Ok(None);
    }
    let result = read_profile(session).await;
    if result.is_err() {
        *current = None;
    }
    result.map(Some)
}

#[tauri::command]
pub async fn soma_sign_out(state: tauri::State<'_, Account>) -> Result<(), &'static str> {
    let mut current = state.lock().await;
    if let Some(session) = current.take() {
        logout(session).await?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    #[ignore = "requires running local SOMA lab and its synthetic accounts file"]
    async fn loopback_login_profile_logout() {
        let path = std::env::var("SOMA_TEST_ACCOUNTS").unwrap();
        let data: serde_json::Value =
            serde_json::from_slice(&std::fs::read(path).unwrap()).unwrap();
        let a = &data["a"];
        let (session, profile) = login(
            a["email"].as_str().unwrap().into(),
            a["password"].as_str().unwrap().into(),
            None,
        )
        .await
        .unwrap();
        assert!(read_profile(&session).await.unwrap().soma_user_id == profile.soma_user_id);
        logout(session).await.unwrap();
    }
}
