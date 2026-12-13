#[cfg(desktop)]
pub use keyring::{Entry, Error};
#[cfg(mobile)]
pub use keyring_core::{Entry, Error};

pub fn entry(service: &str, account: &str) -> Result<Entry, Error> {
    #[cfg(target_os = "ios")]
    {
        use keyring_core::api::CredentialStoreApi;
        apple_native_keyring_store::protected::Store::new()?.build(service, account, None)
    }
    #[cfg(target_os = "android")]
    {
        use keyring_core::api::CredentialStoreApi;
        // Tauri's Android activity installs the shared NDK context before commands run.
        android_native_keyring_store::Store::new()?.build(service, account, None)
    }
    #[cfg(desktop)]
    Entry::new(service, account)
}
