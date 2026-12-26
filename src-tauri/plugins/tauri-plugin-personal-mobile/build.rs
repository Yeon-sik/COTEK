fn main() {
    tauri_plugin::Builder::new(&[
        "permission",
        "request_permission",
        "pending",
        "schedule",
        "cancel",
        "pick_vault",
        "share_markdown",
        "take_quick_capture",
        "set_tab_bar",
    ])
    .ios_path("ios")
    .build();
}
