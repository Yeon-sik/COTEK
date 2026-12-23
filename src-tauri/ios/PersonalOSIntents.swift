import AppIntents

@available(iOS 16.0, *)
struct OpenTodayRecordsIntent: AppIntent {
    static let title: LocalizedStringResource = "오늘 기록"
    static let openAppWhenRun = true
    @available(iOS 26.0, *)
    static var supportedModes: IntentModes { .foreground(.immediate) }

    @MainActor func perform() async throws -> some IntentResult {
        personal_os_open_today_records()
        return .result()
    }
}

@available(iOS 16.0, *)
struct OpenQuickCaptureIntent: AppIntent {
    static let title: LocalizedStringResource = "빠른 입력"
    static let openAppWhenRun = true
    @available(iOS 26.0, *)
    static var supportedModes: IntentModes { .foreground(.immediate) }

    @MainActor func perform() async throws -> some IntentResult {
        personal_os_open_quick_capture()
        return .result()
    }
}

@available(iOS 16.0, *)
struct PersonalOSShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(intent: OpenTodayRecordsIntent(), phrases: ["Open today's records in \(.applicationName)"],
                    shortTitle: "오늘 기록", systemImageName: "calendar")
        AppShortcut(intent: OpenQuickCaptureIntent(), phrases: ["Open quick capture in \(.applicationName)"],
                    shortTitle: "빠른 입력", systemImageName: "square.and.pencil")
    }
}
