use super::*;
use crate::provider_fixture::ProviderFixture;

struct LocalGitHub {
    http: ReqwestTransport,
    service: ProviderFixture,
}

impl GitHubTransport for LocalGitHub {
    fn send<'a>(
        &'a self,
        mut request: GitHubHttpRequest,
    ) -> Pin<Box<dyn Future<Output = Result<GitHubHttpResponse, GitHubTransportError>> + Send + 'a>>
    {
        let expected = if request.path.starts_with("/login/") {
            GITHUB_OAUTH_BASE_URL
        } else {
            GITHUB_API_BASE_URL
        };
        assert_eq!(request.base_url, expected);
        request.base_url = self.service.origin();
        self.http.send(request)
    }
}

#[tokio::test]
#[ignore = "requires Node, npm ci and loopback networking"]
async fn device_flow_repository_branches_commits_and_pulls() {
    let api = GitHubApi::new(LocalGitHub {
        http: ReqwestTransport::new().unwrap(),
        service: ProviderFixture::start("github"),
    });
    let flow = api.start_device_flow("fixture-client").await.unwrap();
    assert_eq!(flow.user_code, "ABCD-EFGH");
    assert!(matches!(
        api.poll_token("fixture-client", &flow.device_code)
            .await
            .unwrap(),
        DeviceTokenPoll::Pending { .. }
    ));
    let DeviceTokenPoll::Authorized(credential) = api
        .poll_token("fixture-client", &flow.device_code)
        .await
        .unwrap()
    else {
        panic!("expected a synthetic authorization")
    };
    let token = SecretString::new(credential.access_token);
    let result = api
        .list_repositories_with_diagnostic(&token, Some("mobile"))
        .await;
    assert_eq!(result.diagnostic.state, GitHubRepositoryListState::Ready);
    assert_eq!(result.repositories.len(), 1);
    let project = &result.repositories[0];
    assert_eq!(project.full_name, "fixture/mobile");
    let branches = api
        .list_branches(&token, &project.owner, &project.name)
        .await
        .unwrap();
    assert_eq!(branches[0].name, "main");
    assert!(branches[0].protected);
    let summary = api
        .read_repository(&token, &project.owner, &project.name, &branches[0].name)
        .await
        .unwrap();
    assert_eq!(summary.remote_head.unwrap().message, "Fixture change");
    assert_eq!(summary.open_pull_requests[0].number, 3);
    let history = api
        .read_commit_history(&token, &project.owner, &project.name, "main", 1)
        .await
        .unwrap();
    assert_eq!(history.commits[0].sha, "a".repeat(40));
    assert!(!history.has_next_page);
}
