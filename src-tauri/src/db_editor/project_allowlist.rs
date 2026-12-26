use super::error::{DbEditorError, DbEditorErrorCode};
use super::management_api_adapter::validate_project_ref;

/// Projects this build may open, as comma-separated Supabase project refs.
/// Fixed at compile time so neither the webview nor a stored PAT can widen it.
const ALLOWED_PROJECTS: Option<&str> = option_env!("COTEK_DB_EDITOR_PROJECTS");

/// A PAT reaches every project of its owner, production included. Only listed
/// projects are usable; an unset or empty list denies all of them.
pub struct ProjectAllowlist(Vec<String>);

impl ProjectAllowlist {
    pub fn from_build() -> Self {
        Self::parse(ALLOWED_PROJECTS.unwrap_or_default())
    }

    /// Invalid entries are dropped, which keeps the project denied.
    pub fn parse(value: &str) -> Self {
        Self(
            value
                .split(',')
                .filter_map(|entry| validate_project_ref(entry).ok())
                .collect(),
        )
    }

    pub fn contains(&self, project_ref: &str) -> bool {
        // Even an accidental allowlist entry must never enable the hosted SOMA backend.
        Some(project_ref) != option_env!("COTEK_SOMA_PROJECT_REF")
            && self.0.iter().any(|allowed| allowed == project_ref)
    }

    /// Returns the normalized ref so callers build paths only from it.
    pub fn authorize(&self, project_ref: &str) -> Result<String, DbEditorError> {
        let project_ref = validate_project_ref(project_ref)?;

        if self.contains(&project_ref) {
            return Ok(project_ref);
        }

        Err(DbEditorError::new(
            DbEditorErrorCode::ProjectNotAllowed,
            "이 빌드에서 허용하지 않은 프로젝트입니다. 요청을 보내지 않았습니다.",
        ))
    }
}

#[cfg(test)]
mod tests {
    use super::ProjectAllowlist;
    use crate::db_editor::error::DbEditorErrorCode;

    #[test]
    fn hosted_soma_is_excluded_even_if_listed() {
        if let Some(project) = option_env!("COTEK_SOMA_PROJECT_REF") {
            assert!(ProjectAllowlist::parse(project).authorize(project).is_err());
        }
    }

    #[test]
    fn empty_list_denies_every_project() {
        for value in ["", " ", ",", " , ,"] {
            let error = ProjectAllowlist::parse(value)
                .authorize("project-a")
                .expect_err("nothing is allowed by default");
            assert_eq!(error.code, DbEditorErrorCode::ProjectNotAllowed);
        }
    }

    #[test]
    fn build_list_comes_only_from_the_compile_time_variable() {
        // Run with COTEK_DB_EDITOR_PROJECTS=project-a to cover the listed case.
        let listed = option_env!("COTEK_DB_EDITOR_PROJECTS") == Some("project-a");
        assert_eq!(ProjectAllowlist::from_build().contains("project-a"), listed);
        assert!(!ProjectAllowlist::from_build().contains("production"));
    }

    #[test]
    fn allows_only_exact_refs() {
        let allowed = ProjectAllowlist::parse(" project-a , project-b ");

        assert_eq!(allowed.authorize(" project-a ").unwrap(), "project-a");
        assert_eq!(allowed.authorize("project-b").unwrap(), "project-b");
        for denied in ["project", "project-", "project-aa", "project-c"] {
            assert_eq!(
                allowed.authorize(denied).unwrap_err().code,
                DbEditorErrorCode::ProjectNotAllowed
            );
        }
    }

    #[test]
    fn wildcards_and_malformed_entries_do_not_open_access() {
        let allowed = ProjectAllowlist::parse("*,project-*,../project-a,PROJECT-A,project-a/x");

        assert!(allowed.authorize("project-a").is_err());
        assert_eq!(
            allowed.authorize("project-a/../b").unwrap_err().code,
            DbEditorErrorCode::InvalidIdentifier
        );
    }
}
