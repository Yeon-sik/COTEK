import XCTest

class AppTestCase: XCTestCase {
    let app = XCUIApplication(bundleIdentifier: "com.yeonsik.note")

    // WKWebView exposes clipped controls as hittable. The Settings panel also
    // has padding below its scroll area, above the floating button and tab bar.
    func revealInSettings(_ element: XCUIElement) {
        XCTAssertTrue(element.waitForExistence(timeout: 12), app.debugDescription)
        let bounds = app.frame
        let top = bounds.minY + bounds.height * 0.36
        let bottom = bounds.minY + bounds.height * 0.75
        for _ in 0..<20 {
            let y = element.frame.midY
            if (top...bottom).contains(y) && element.isHittable { return }
            let movingDown = y > bottom
            let start = app.coordinate(withNormalizedOffset: CGVector(dx: 0.50, dy: movingDown ? 0.65 : 0.45))
            let end = app.coordinate(withNormalizedOffset: CGVector(dx: 0.50, dy: movingDown ? 0.45 : 0.65))
            start.press(forDuration: 0.1, thenDragTo: end, withVelocity: .slow, thenHoldForDuration: 0.2)
        }
        XCTFail("Settings control is outside the visible panel: \(element). \(app.debugDescription)")
    }

    func tapInSettings(_ element: XCUIElement) {
        revealInSettings(element)
        element.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
    }

    @discardableResult
    func openFolderPicker(_ button: XCUIElement) -> XCUIElement {
        tapInSettings(button)
        // Files mounts its remote accessibility tree asynchronously. On Recents
        // the action button is present but disabled until a folder is selected.
        let action = app.navigationBars.buttons.matching(NSPredicate(
            format: "identifier == %@ OR label IN %@", "DOCPicker.actionButton",
            ["Open", "열기", "Choose", "선택", "Done", "완료"]
        )).firstMatch
        XCTAssertTrue(action.waitForExistence(timeout: 75), "Files picker did not appear")
        return action
    }

    func closeEditor(_ close: XCUIElement) {
        close.tap()
        let dismissed = XCTNSPredicateExpectation(predicate: NSPredicate { _, _ in
            !close.exists || !close.isHittable
        }, object: nil)
        XCTAssertEqual(XCTWaiter.wait(for: [dismissed], timeout: 10), .completed, app.debugDescription)
    }

    func capture(memo: Bool, text: String) {
        let open = app.buttons["빠른 입력 열기"].firstMatch
        XCTAssertTrue(open.waitForExistence(timeout: 50), app.debugDescription)
        open.tap()
        let field = app.webViews.descendants(matching: .any).matching(identifier: "할 일 입력").firstMatch
        XCTAssertTrue(field.waitForExistence(timeout: 10), app.debugDescription)
        let save = app.buttons["저장"].firstMatch
        XCTAssertTrue(save.waitForExistence(timeout: 35), app.debugDescription)
        field.tap()
        field.typeText((memo ? "#memo " : "") + text)
        let done = app.toolbars.buttons["Done"].firstMatch
        if done.exists && done.isHittable { done.tap() }
        XCTAssertTrue(save.isEnabled, app.debugDescription)
        save.tap()
        let dismissed = XCTNSPredicateExpectation(predicate: NSPredicate(format: "exists == false"), object: field)
        XCTAssertEqual(XCTWaiter.wait(for: [dismissed], timeout: 12), .completed, app.debugDescription)
        app.terminate()
    }

}

final class CaptureTests: AppTestCase {
    func testEditorHasAnIsolatedLocalKeychainAndCanReturnHome() {
        continueAfterFailure = false
        app.launch()
        let settings = app.buttons["설정"].firstMatch
        XCTAssertTrue(settings.waitForExistence(timeout: 35), app.debugDescription)
        settings.tap()
        let open = app.webViews.buttons["Supabase 데이터 편집기 열기"].firstMatch
        let advanced = app.webViews.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", "고급 설정")).firstMatch
        func revealLauncher() {
            XCTAssertTrue(advanced.waitForExistence(timeout: 12), app.debugDescription)
            if !open.exists { tapInSettings(advanced) }
            XCTAssertTrue(open.waitForExistence(timeout: 12), app.debugDescription)
        }
        revealLauncher()
        tapInSettings(open)
        let field = app.secureTextFields.matching(NSPredicate(format: "label == %@ OR placeholderValue == %@",
            "Supabase PAT", "Supabase PAT 입력")).firstMatch
        XCTAssertTrue(field.waitForExistence(timeout: 20), app.debugDescription)
        field.tap()
        field.typeText("local-smoke-only")
        let done = app.toolbars.buttons.matching(NSPredicate(format: "label IN %@", ["Done", "완료"])).firstMatch
        if done.exists && done.isHittable { done.tap() }
        app.buttons["저장"].firstMatch.tap()
        let saved = app.staticTexts["저장됨"].firstMatch
        XCTAssertTrue(saved.waitForExistence(timeout: 12), app.debugDescription)
        let close = app.buttons["편집기 닫기"].firstMatch
        XCTAssertTrue(close.waitForExistence(timeout: 10), app.debugDescription)
        closeEditor(close)
        revealLauncher()
        tapInSettings(open)
        XCTAssertTrue(saved.waitForExistence(timeout: 20), app.debugDescription)

        app.terminate()
        app.launch()
        XCTAssertTrue(settings.waitForExistence(timeout: 35), app.debugDescription)
        settings.tap()
        revealLauncher()
        tapInSettings(open)
        XCTAssertTrue(saved.waitForExistence(timeout: 20), app.debugDescription)
        app.buttons["삭제"].firstMatch.tap()
        XCTAssertTrue(app.staticTexts["PAT 필요"].firstMatch.waitForExistence(timeout: 10), app.debugDescription)
        closeEditor(close)
        revealLauncher()
        app.terminate()
    }

    func testSaveTerminateAndReopen() {
        continueAfterFailure = false
        app.launch()
        capture(memo: true, text: "Local smoke memo")
        app.launch()
        capture(memo: false, text: "Local smoke task")
        app.launch()
        let records = app.buttons["기록"].firstMatch
        XCTAssertTrue(records.waitForExistence(timeout: 30), app.debugDescription)
        records.tap()
        app.webViews.descendants(matching: .any).matching(identifier: "메모").firstMatch.tap()
        let note = app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS[c] %@ OR value CONTAINS[c] %@", "Local smoke memo", "Local smoke memo")).firstMatch
        XCTAssertTrue(note.waitForExistence(timeout: 10), app.debugDescription)
        app.terminate()
    }

    func testVaultCanOpenAndCancelNativeFolderPicker() {
        continueAfterFailure = false
        app.launch()
        let settings = app.buttons["설정"].firstMatch
        XCTAssertTrue(settings.waitForExistence(timeout: 35), app.debugDescription)
        settings.tap()
        let choose = app.buttons["폴더 선택"].firstMatch
        openFolderPicker(choose)
        // UIDocumentPickerViewController runs in the simulator's system language.
        let cancel = app.navigationBars.buttons.matching(NSPredicate(format: "label IN %@", ["Cancel", "취소"])).firstMatch
        XCTAssertTrue(cancel.waitForExistence(timeout: 35), app.debugDescription)
        cancel.tap()
        let closed = XCTNSPredicateExpectation(predicate: NSPredicate(format: "exists == false"), object: cancel)
        XCTAssertEqual(XCTWaiter.wait(for: [closed], timeout: 10), .completed, app.debugDescription)
        XCTAssertTrue(choose.wait(for: \.isEnabled, toEqual: true, timeout: 12), "Folder selection did not recover after cancellation")
        app.terminate()
    }
}
