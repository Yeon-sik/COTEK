fn main() {
    println!("cargo:rerun-if-env-changed=COTEK_SOMA_PROJECT_REF");
    println!("cargo:rerun-if-env-changed=COTEK_DB_EDITOR_PROJECTS");
    if let Ok(project) = std::env::var("COTEK_SOMA_PROJECT_REF") {
        assert!(
            project.len() == 20
                && project
                    .bytes()
                    .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit()),
            "invalid SOMA build target"
        );
        assert!(
            std::env::var_os("COTEK_SOMA_LOCAL").is_none(),
            "build local and hosted SOMA separately"
        );
    }
    println!("cargo:rustc-check-cfg=cfg(cotek_public)");
    println!("cargo:rerun-if-changed=tauri.conf.json");
    println!("cargo:rerun-if-env-changed=COTEK_BUILD_IDENTIFIER");
    let source = std::fs::read_to_string("tauri.conf.json").expect("native configuration missing");
    let config: serde_json::Value =
        serde_json::from_str(&source).expect("invalid native configuration");
    if let Ok(expected) = std::env::var("COTEK_BUILD_IDENTIFIER") {
        assert_eq!(
            config["identifier"].as_str(),
            Some(expected.as_str()),
            "wrong native edition"
        );
    }
    let public = match config["identifier"].as_str() {
        Some("com.yeonsik.cotek") => true,
        Some("com.yeonsik.note") => false,
        _ => panic!("unknown COTEK edition"),
    };
    if public {
        println!("cargo:rustc-cfg=cotek_public");
    }
    macro_rules! commands {
        ($($private:literal,)*) => {
            &[
                "soma_login",
                "soma_profile",
                "soma_sign_out",
                "soma_cloud_profile",
                "soma_cloud_login",
                "soma_cloud_logout",
                "soma_cloud_sync",
                "soma_cloud_load",
                "soma_cloud_save",
                "load_local_snapshot",
                "save_local_snapshot",
                "deadline_exact_alarm_status",
                "deadline_open_exact_alarm_settings",
                "load_persisted_device",
                "save_persisted_device",
                "quick_capture_shortcut_status",
                "show_quick_capture",
                $($private,)*
            ]
        };
    }
    let commands: &'static [&'static str] = if public {
        commands!()
    } else {
        commands!(
            "load_runtime_config",
            "db_editor_pat_status",
            "db_editor_save_pat",
            "db_editor_verify_pat",
            "db_editor_delete_pat",
            "db_editor_list_projects",
            "db_editor_list_schemas",
            "db_editor_list_tables",
            "db_editor_get_table_metadata",
            "db_editor_list_rows",
            "update_db_row",
            "open_db_editor_window",
            "open_project_workspace_window",
            "github_config_status",
            "github_save_config",
            "github_delete_config",
            "github_connection_status",
            "github_device_flow_start",
            "github_device_flow_poll",
            "github_device_flow_cancel",
            "github_disconnect",
            "github_list_repositories",
            "github_list_branches",
            "github_read_repository",
            "github_read_commit_history",
            "knowledge_vault_get_config",
            "knowledge_vault_set_path",
            "knowledge_vault_create_document",
            "knowledge_vault_write_generated_file",
            "knowledge_vault_update_document",
            "knowledge_vault_move_file",
            "knowledge_vault_open_file",
        )
    };
    tauri_build::try_build(
        tauri_build::Attributes::new()
            .app_manifest(tauri_build::AppManifest::new().commands(commands)),
    )
    .expect("failed to build Tauri application manifest");
}
