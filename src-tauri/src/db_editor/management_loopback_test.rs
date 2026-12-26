use super::*;
use crate::db_editor::{
    database_crud_adapter::{ColumnChange, DatabaseCrudAdapter, RowIdentity},
    metadata_adapter::MetadataAdapter,
};
use crate::provider_fixture::ProviderFixture;
use serde_json::json;

#[tokio::test]
#[ignore = "requires Node, npm ci and loopback networking"]
async fn project_metadata_update_and_readback_in_postgres() {
    let fixture = ProviderFixture::start("management");
    let mut transport = ReqwestTransport::new().unwrap();
    assert_eq!(transport.origin, MANAGEMENT_API_BASE_URL);
    transport.origin = fixture.origin().into();
    let api = || {
        ManagementApiAdapter::new("fixture-pat".into(), transport.clone()).allowing("local-project")
    };
    let projects = api().list_projects().await.unwrap();
    let project = &projects[0].project_ref;
    assert_eq!(project, "local-project");
    let denied = ManagementApiAdapter::new("fixture-pat".into(), transport.clone())
        .allowing("another-project")
        .run_read_only_query(project, "SELECT 1", Vec::new())
        .await;
    assert_eq!(
        denied.unwrap_err().code,
        DbEditorErrorCode::ProjectNotAllowed
    );
    let catalog = MetadataAdapter::new(api());
    assert!(catalog
        .list_schemas(project)
        .await
        .unwrap()
        .iter()
        .any(|schema| schema.name == "public"));
    let table = catalog
        .get_table_metadata(project, "public", "fixture_notes")
        .await
        .unwrap();
    assert_eq!(table.primary_key, ["id"]);
    let editor = DatabaseCrudAdapter::new(api());
    let initial = editor.select_page(project, &table, 0, 5).await.unwrap();
    assert_eq!(initial.rows[0]["label"], "Before");
    let identity = RowIdentity {
        values: vec![("id".into(), initial.rows[0]["id"].clone())],
    };
    let changes = [ColumnChange {
        name: "label".into(),
        value: json!("Fixture's update"),
    }];
    let updated = editor
        .update_row(project, &table, &identity, &changes)
        .await
        .unwrap();
    assert_eq!(updated["label"], "Fixture's update");
    let saved = editor.select_page(project, &table, 0, 5).await.unwrap();
    assert_eq!(saved.rows, [updated, initial.rows[1].clone()]);
    let missing = RowIdentity {
        values: vec![("id".into(), json!(3))],
    };
    assert!(editor
        .update_row(project, &table, &missing, &changes)
        .await
        .is_err());
}
