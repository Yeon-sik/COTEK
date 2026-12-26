import AppIntentsTesting
import XCTest

final class AppIntentEntryTests: XCTestCase {
    let app = XCUIApplication(bundleIdentifier: "com.yeonsik.note")

    @MainActor
    private func runFromBackground(_ intentName: String) async throws {
        continueAfterFailure = false
        app.launch()
        let settings = app.tabBars.buttons.matching(NSPredicate(format: "label == %@", "설정")).firstMatch
        XCTAssertTrue(settings.waitForExistence(timeout: 35), app.debugDescription)
        settings.tap()
        XCTAssertTrue(app.webViews.switches["시스템"].firstMatch.waitForExistence(timeout: 10), app.debugDescription)
        XCUIDevice.shared.press(.home)

        let definitions = IntentDefinitions(bundleIdentifier: "com.yeonsik.note")
        try await definitions.intents[intentName].makeIntent().run()
        XCTAssertTrue(app.wait(for: .runningForeground, timeout: 20), app.debugDescription)
    }

    @MainActor
    func testTodayRecordsIntentOpensCurrentDay() async throws {
        try await runFromBackground("OpenTodayRecordsIntent")
        let today = app.webViews.staticTexts["오늘 일정"].firstMatch
        XCTAssertTrue(today.waitForExistence(timeout: 20), app.debugDescription)
    }

    @MainActor
    func testQuickCaptureIntentOpensEditableSheet() async throws {
        try await runFromBackground("OpenQuickCaptureIntent")
        let input = app.webViews.descendants(matching: .any).matching(identifier: "할 일 입력").firstMatch
        XCTAssertTrue(input.waitForExistence(timeout: 20), app.debugDescription)
        XCTAssertTrue(input.isHittable, app.debugDescription)
        XCTAssertTrue(app.webViews.buttons["닫기"].firstMatch.isHittable, app.debugDescription)
    }
}
