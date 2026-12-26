// swift-tools-version:5.5
import PackageDescription

let package = Package(
    name: "tauri-plugin-personal-mobile",
    platforms: [.iOS(.v13)],
    products: [.library(name: "tauri-plugin-personal-mobile", type: .static, targets: ["PersonalMobile"])],
    dependencies: [.package(name: "Tauri", path: "../.tauri/tauri-api")],
    targets: [.target(name: "PersonalMobile", dependencies: ["Tauri"], path: "Sources")]
)
