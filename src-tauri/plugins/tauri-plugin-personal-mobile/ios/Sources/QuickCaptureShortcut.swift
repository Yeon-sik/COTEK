import UIKit

// Both App Intents and Home Screen actions run in the app process on the main thread.
// Hold the route until the shared React screen has registered its listener.
@MainActor
enum QuickCaptureShortcut {
    enum Action: String {
        case capture = "quick-capture"
        case records = "today-records"
    }

    private static var pending: [Action] = []
    private static var notify: (() -> Void)?

    static func request(_ action: Action) {
        if pending.last != action { pending.append(action) }
        notify?()
    }

    static func take() -> [String] {
        defer { pending.removeAll() }
        return pending.map(\.rawValue)
    }

    static func install(notify: @escaping () -> Void) {
        self.notify = notify
        // Older installs published the capture item dynamically; both items now ship in Info.plist.
        let app = UIApplication.shared
        if let items = app.shortcutItems, items.contains(where: { $0.type == "com.yeonsik.note.quick-capture" }) {
            app.shortcutItems = items.filter { $0.type != "com.yeonsik.note.quick-capture" }
        }
        if !pending.isEmpty { notify() }
    }
}

@MainActor @_cdecl("personal_os_open_quick_capture")
public func openQuickCaptureEntry() { QuickCaptureShortcut.request(.capture) }

@MainActor @_cdecl("personal_os_open_today_records")
public func openTodayRecordsEntry() { QuickCaptureShortcut.request(.records) }
