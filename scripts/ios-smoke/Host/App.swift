import UIKit

@main
class AppDelegate: UIResponder, UIApplicationDelegate {
    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        if Bundle.main.bundleIdentifier == "com.yeonsik.smokehost" {
            let files = FileManager.default
            do {
                let documents = try files.url(for: .documentDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
                let folder = documents.appendingPathComponent("Parity Vault", isDirectory: true)
                try files.createDirectory(at: folder, withIntermediateDirectories: true)
                let marker = folder.appendingPathComponent("Parity fixture.txt")
                try "Local iOS test folder".write(to: marker, atomically: true, encoding: .utf8)
            } catch {
                fatalError("Could not prepare the simulator Files fixture: \(error)")
            }
        }
        return true
    }
}

final class FixtureSceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options: UIScene.ConnectionOptions) {
        guard let scene = scene as? UIWindowScene else { return }
        let window = UIWindow(windowScene: scene)
        window.rootViewController = UIViewController()
        self.window = window
        window.makeKeyAndVisible()
    }
}
