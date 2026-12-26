import Foundation
import XCTest

final class IntegrationTests: XCTestCase {
    private let app = XCUIApplication(bundleIdentifier: "com.yeonsik.note")

    private func text(_ part: String) -> XCUIElement {
        app.webViews.descendants(matching: .any).matching(
            NSPredicate(format: "label CONTAINS %@ OR value CONTAINS %@", part, part)
        ).firstMatch
    }

    private func button(_ label: String) -> XCUIElement {
        app.buttons[label].firstMatch
    }

    private func tapSettingsControl(_ element: XCUIElement) {
        XCTAssertTrue(element.waitForExistence(timeout: 20), app.debugDescription)
        let frame = app.frame
        for _ in 0..<20 {
            let y = (element.frame.midY - frame.minY) / frame.height
            if (0.34...0.60).contains(y) && element.isHittable {
                element.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
                return
            }
            let down = y > 0.60
            let start = app.coordinate(withNormalizedOffset: CGVector(dx: 0.50, dy: down ? 0.65 : 0.45))
            let end = app.coordinate(withNormalizedOffset: CGVector(dx: 0.50, dy: down ? 0.45 : 0.65))
            start.press(forDuration: 0.1, thenDragTo: end, withVelocity: .slow, thenHoldForDuration: 0.2)
        }
        XCTFail("Settings control did not become visible: \(element)")
    }

    private func dismissKeyboard() {
        let done = app.toolbars.buttons.matching(NSPredicate(format: "label IN %@", ["Done", "완료"])).firstMatch
        if done.exists && done.isHittable { done.tap() }
    }

    // The driver changes only the independent synthetic service. Every record
    // action and every assertion on application behavior goes through the app.
    private func driver(_ action: String) throws -> [String: Int] {
        var request = URLRequest(url: URL(string: "https://127.0.0.1:17683/driver/" + action)!)
        request.httpMethod = action == "state" ? "GET" : "POST"
        request.setValue("ios-ui", forHTTPHeaderField: "X-Fixture-Driver")
        request.timeoutInterval = 8
        let completed = expectation(description: action)
        var result: Result<[String: Int], Error>?
        URLSession.shared.dataTask(with: request) { data, response, error in
            defer { completed.fulfill() }
            if let error { result = .failure(error); return }
            guard (response as? HTTPURLResponse)?.statusCode == 200, let data else {
                result = .failure(URLError(.badServerResponse)); return
            }
            result = Result { try JSONDecoder().decode([String: Int].self, from: data) }
        }.resume()
        wait(for: [completed], timeout: 12)
        return try XCTUnwrap(result).get()
    }

    private func waitForRequest(_ name: String, timeout: TimeInterval = 30) throws {
        let deadline = Date().addingTimeInterval(timeout)
        repeat {
            if (try driver("state")[name] ?? 0) > 0 { return }
            Thread.sleep(forTimeInterval: 0.35)
        } while Date() < deadline
        XCTFail("The loopback service did not observe \(name)")
    }

    func testSignedInOfflineRecordAndPeerUpdate() throws {
        continueAfterFailure = false
        app.launch()
        XCTAssertTrue(button("설정").waitForExistence(timeout: 45))
        button("설정").tap()
        let email = app.textFields.matching(NSPredicate(format: "placeholderValue == %@", "email@example.com")).firstMatch
        let password = app.secureTextFields.matching(NSPredicate(format: "placeholderValue == %@", "비밀번호")).firstMatch
        tapSettingsControl(email)
        email.typeText("ios@example.test")
        dismissKeyboard()
        tapSettingsControl(password)
        password.typeText("Fixture123")
        dismissKeyboard()
        tapSettingsControl(button("로그인"))
        XCTAssertTrue(text("로그인됨").waitForExistence(timeout: 25), app.debugDescription)
        XCTAssertTrue(text("Fixture Windows").waitForExistence(timeout: 35), app.debugDescription)
        try waitForRequest("authenticatedSubscription")
        button("홈").tap()
        XCTAssertTrue(text("확정 내역 9건").waitForExistence(timeout: 30), app.debugDescription)
        XCTAssertTrue(text("71.8").waitForExistence(timeout: 20), app.debugDescription)

        button("기록").tap()
        app.webViews.descendants(matching: .any).matching(identifier: "메모").firstMatch.tap()
        XCTAssertFalse(text("Network peer memo").exists)
        _ = try driver("publish")
        XCTAssertTrue(text("Network peer memo").waitForExistence(timeout: 20), app.debugDescription)

        _ = try driver("offline")
        button("빠른 입력 열기").tap()
        let field = app.webViews.descendants(matching: .any).matching(identifier: "할 일 입력").firstMatch
        XCTAssertTrue(field.waitForExistence(timeout: 10))
        field.tap()
        field.typeText("#memo Network queued memo")
        dismissKeyboard()
        button("저장").tap()
        XCTAssertTrue(text("Network queued memo").waitForExistence(timeout: 20), app.debugDescription)
        try waitForRequest("outage")
        app.terminate()
        _ = try driver("online")
        app.launch()
        XCTAssertTrue(button("설정").waitForExistence(timeout: 40))
        button("설정").tap()
        XCTAssertTrue(text("로그인됨").waitForExistence(timeout: 20), app.debugDescription)
        tapSettingsControl(button("수동 동기화"))
        try waitForRequest("recoveredUpload")
        try waitForRequest("read_personal_os_sync_changes_v1")
        tapSettingsControl(button("로그아웃"))
        XCTAssertTrue(button("로그인").waitForExistence(timeout: 18), app.debugDescription)
        try waitForRequest("signOut")
        _ = try driver("finish")
        app.terminate()
    }
}
