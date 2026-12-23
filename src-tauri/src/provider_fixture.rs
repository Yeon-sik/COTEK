use std::io::{BufRead, BufReader};
use std::net::{Ipv4Addr, SocketAddrV4};
use std::path::Path;
use std::process::{Child, Command, Stdio};

// Each test owns a different ephemeral port, process and in-memory database.
pub struct ProviderFixture {
    child: Child,
    address: SocketAddrV4,
}

impl ProviderFixture {
    pub fn start(provider: &str) -> Self {
        let script = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../scripts/ios-smoke-fixtures/native-providers.mjs");
        let mut child = Command::new("node")
            .arg(script)
            .arg(provider)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .spawn()
            .expect("start fixture (requires Node and npm ci)");
        let mut port = String::new();
        BufReader::new(child.stdout.take().unwrap())
            .read_line(&mut port)
            .expect("read fixture port");
        let port = port.trim().parse().expect("fixture did not start");
        Self {
            child,
            address: SocketAddrV4::new(Ipv4Addr::LOCALHOST, port),
        }
    }

    pub fn origin(&self) -> String {
        format!("http://{}", self.address)
    }
}

impl Drop for ProviderFixture {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}
