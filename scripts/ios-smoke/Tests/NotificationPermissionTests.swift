import XCTest

final class NotificationPermissionTests: AppTestCase {
    func testGrantNotificationPermissionThroughSettings() {
        continueAfterFailure = false
        app.launch()
        let settings = app.tabBars.buttons.matching(NSPredicate(format: "label == %@", "설정")).firstMatch
        XCTAssertTrue(settings.waitForExistence(timeout: 30), app.debugDescription)
        settings.tap()
        let enable = app.webViews.descendants(matching: .any).matching(identifier: "마감 알림 사용").firstMatch
        tapInSettings(enable)
        let springboard = XCUIApplication(bundleIdentifier: "com.apple.springboard")
        let allow = springboard.alerts.buttons.matching(NSPredicate(format: "label IN %@", ["Allow", "허용"])).firstMatch
        XCTAssertTrue(allow.waitForExistence(timeout: 12), springboard.debugDescription)
        allow.tap()
        let allowed = app.webViews.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", "미래 예약")).firstMatch
        XCTAssertTrue(allowed.waitForExistence(timeout: 12), app.debugDescription)
    }
}
