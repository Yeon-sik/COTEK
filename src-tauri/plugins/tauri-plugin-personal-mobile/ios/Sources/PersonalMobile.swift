import Tauri
import UIKit
import UserNotifications
import WebKit

private struct Reminder: Decodable {
    let id: Int
    let title: String
    let body: String
    let epoch: Double
}
private struct Identifiers: Decodable { let ids: [Int] }
private struct PendingReminder: Encodable { let id: Int; let title: String; let body: String }
private struct Vault: Encodable { let vaultPath: String? }
private struct Document: Decodable { let fileName: String; let markdown: String }
private struct DocumentPath: Decodable { let path: String }

final class PersonalMobile: Plugin, UIDocumentPickerDelegate, UNUserNotificationCenterDelegate {
    private let center = UNUserNotificationCenter.current()
    private let prefix = "personal-os.deadline."
    private let bookmarkKey = "personal-os.vault-bookmark.v1"
    private var activeVault: URL?
    private var picking: Invoke?
    private weak var mainWebview: WKWebView?
    @MainActor private lazy var navigation = AppTabBar()

    override func load(webview: WKWebView) {
        if mainWebview == nil { mainWebview = webview }
        center.delegate = self
        DispatchQueue.main.async {
            QuickCaptureShortcut.install { [weak self] in
                self?.mainWebview?.evaluateJavaScript("window.dispatchEvent(new Event('personal-os-quick-capture'))")
            }
        }
    }

    @objc func takeQuickCapture(_ invoke: Invoke) {
        DispatchQueue.main.async { invoke.resolve(QuickCaptureShortcut.take()) }
    }

    @objc func setTabBar(_ invoke: Invoke) throws {
        let state = try invoke.parseArgs(AppTabBar.State.self)
        DispatchQueue.main.async {
            guard let webview = self.mainWebview else { invoke.reject("메인 화면을 찾을 수 없습니다."); return }
            self.navigation.apply(state, to: webview)
            invoke.resolve()
        }
    }

    @objc func permission(_ invoke: Invoke) {
        center.getNotificationSettings { settings in
            invoke.resolve(settings.authorizationStatus == .authorized || settings.authorizationStatus == .provisional)
        }
    }
    @objc func requestPermission(_ invoke: Invoke) {
        center.requestAuthorization(options: [.alert, .sound]) { granted, error in
            if let error = error { invoke.reject(error.localizedDescription) } else { invoke.resolve(granted) }
        }
    }
    func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification,
                                withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void) {
        completionHandler([.alert, .sound])
    }
    @objc func pending(_ invoke: Invoke) {
        center.getPendingNotificationRequests { requests in
            invoke.resolve(requests.compactMap { request -> PendingReminder? in
                guard request.identifier.hasPrefix(self.prefix),
                      let id = Int(request.identifier.dropFirst(self.prefix.count)) else { return nil }
                return PendingReminder(id: id, title: request.content.title, body: request.content.body)
            })
        }
    }
    @objc func schedule(_ invoke: Invoke) throws {
        let row = try invoke.parseArgs(Reminder.self)
        let interval = Date(timeIntervalSince1970: row.epoch).timeIntervalSinceNow
        guard row.id > 0, interval > 0 else { invoke.reject("예약 시각이 지났습니다."); return }
        let content = UNMutableNotificationContent()
        content.title = row.title
        content.body = row.body
        content.sound = .default
        let trigger = UNTimeIntervalNotificationTrigger(timeInterval: interval, repeats: false)
        center.add(UNNotificationRequest(identifier: prefix + String(row.id), content: content, trigger: trigger)) { error in
            if let error = error { invoke.reject(error.localizedDescription) } else { invoke.resolve() }
        }
    }
    @objc func cancel(_ invoke: Invoke) throws {
        let ids = try invoke.parseArgs(Identifiers.self).ids
        center.removePendingNotificationRequests(withIdentifiers: ids.map { prefix + String($0) })
        invoke.resolve()
    }

    @objc func pickVault(_ invoke: Invoke) {
        DispatchQueue.main.async {
            guard let host = self.mainWebview?.window?.rootViewController, host.presentedViewController == nil, self.picking == nil else {
                invoke.reject("열려 있는 선택 창을 먼저 닫아 주세요."); return
            }
            self.picking = invoke
            let picker = UIDocumentPickerViewController(documentTypes: ["public.folder"], in: .open)
            picker.delegate = self
            host.present(picker, animated: true)
        }
    }
    func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
        picking?.resolve(Vault(vaultPath: nil))
        picking = nil
    }
    func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
        defer { picking = nil }
        guard let url = urls.first, url.startAccessingSecurityScopedResource() else {
            picking?.reject("선택한 폴더의 접근 권한을 얻지 못했습니다."); return
        }
        do {
            let bookmark = try url.bookmarkData(options: .minimalBookmark, includingResourceValuesForKeys: nil, relativeTo: nil)
            UserDefaults.standard.set(bookmark, forKey: bookmarkKey)
            activeVault?.stopAccessingSecurityScopedResource()
            activeVault = url
            picking?.resolve(Vault(vaultPath: url.path))
        } catch {
            url.stopAccessingSecurityScopedResource()
            picking?.reject(error.localizedDescription)
        }
    }
    @objc func resolveVault(_ invoke: Invoke) {
        DispatchQueue.main.async {
            if let active = self.activeVault { invoke.resolve(Vault(vaultPath: active.path)); return }
            guard let data = UserDefaults.standard.data(forKey: self.bookmarkKey) else {
                invoke.resolve(Vault(vaultPath: nil)); return
            }
            do {
                var stale = false
                let url = try URL(resolvingBookmarkData: data, options: [], relativeTo: nil, bookmarkDataIsStale: &stale)
                guard url.startAccessingSecurityScopedResource() else { invoke.reject("Vault 폴더를 다시 선택해 주세요."); return }
                if stale {
                    do {
                        let refreshed = try url.bookmarkData(options: .minimalBookmark, includingResourceValuesForKeys: nil, relativeTo: nil)
                        UserDefaults.standard.set(refreshed, forKey: self.bookmarkKey)
                    } catch { url.stopAccessingSecurityScopedResource(); throw error }
                }
                self.activeVault = url
                invoke.resolve(Vault(vaultPath: url.path))
            } catch { invoke.reject(error.localizedDescription) }
        }
    }
    private func share(_ url: URL, temporaryDirectory: URL? = nil, invoke: Invoke) {
        DispatchQueue.main.async {
            let cleanup = { if let directory = temporaryDirectory { try? FileManager.default.removeItem(at: directory) } }
            guard let host = self.mainWebview?.window?.rootViewController, host.presentedViewController == nil else {
                cleanup(); invoke.reject("다른 창을 닫은 후 다시 시도해 주세요."); return
            }
            let controller = UIActivityViewController(activityItems: [url], applicationActivities: nil)
            controller.popoverPresentationController?.sourceView = host.view
            controller.popoverPresentationController?.sourceRect = CGRect(x: host.view.bounds.midX, y: host.view.bounds.midY, width: 1, height: 1)
            controller.completionWithItemsHandler = { _, _, _, error in
                cleanup()
                if let error = error { invoke.reject(error.localizedDescription) } else { invoke.resolve() }
            }
            host.present(controller, animated: true)
        }
    }
    @objc func sharePath(_ invoke: Invoke) throws {
        let args = try invoke.parseArgs(DocumentPath.self)
        share(URL(fileURLWithPath: args.path), invoke: invoke)
    }
    @objc func shareMarkdown(_ invoke: Invoke) throws {
        let args = try invoke.parseArgs(Document.self)
        let name = args.fileName
        guard name == (name as NSString).lastPathComponent, name.lowercased().hasSuffix(".md"), !name.hasPrefix(".") else {
            invoke.reject("Markdown 파일 이름이 올바르지 않습니다."); return
        }
        let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        let file = directory.appendingPathComponent(name)
        do { try args.markdown.write(to: file, atomically: true, encoding: .utf8) }
        catch { try? FileManager.default.removeItem(at: directory); throw error }
        share(file, temporaryDirectory: directory, invoke: invoke)
    }
}

@_cdecl("init_plugin_personal_mobile")
public func initPlugin() -> Plugin { PersonalMobile() }
