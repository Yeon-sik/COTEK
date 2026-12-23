use serde::{de::DeserializeOwned, Serialize};
use tauri::{
    plugin::{Builder, PluginHandle, TauriPlugin},
    AppHandle, Manager, Runtime,
};

tauri::ios_plugin_binding!(init_plugin_personal_mobile);

struct Mobile<R: Runtime>(PluginHandle<R>);

pub fn init<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("personal-mobile")
        .setup(|app, api| {
            app.manage(Mobile(
                api.register_ios_plugin(init_plugin_personal_mobile)?,
            ));
            Ok(())
        })
        .build()
}

// These selectors are called only by Rust after it validates the vault-relative path.
pub fn vault_command<T: DeserializeOwned, R: Runtime>(
    app: &AppHandle<R>,
    command: &str,
    args: impl Serialize,
) -> Result<T, String> {
    app.state::<Mobile<R>>()
        .0
        .run_mobile_plugin(command, args)
        .map_err(|e| e.to_string())
}
