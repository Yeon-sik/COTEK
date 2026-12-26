import XCTest

final class SystemInteractionTests: AppTestCase {
    override func setUpWithError() throws {
        continueAfterFailure = false
    }

    private func tab(_ label: String) {
        let button = app.tabBars.buttons.matching(NSPredicate(format: "label == %@", label)).firstMatch
        XCTAssertTrue(button.waitForExistence(timeout: 35), app.debugDescription)
        XCTAssertTrue(button.isHittable, app.debugDescription)
        button.tap()
    }

    private var homeCaptureAction: XCUIElement {
        app.webViews.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", "빠른 입력")).firstMatch
    }

    private func tapContent(_ button: XCUIElement, inTaskList: Bool = false) {
        XCTAssertTrue(button.waitForExistence(timeout: 12), app.debugDescription)
        let limits = app.frame
        // The checklist filters stay fixed. Drag inside the list itself, beside
        // the text editor, even when WebKit reports a clipped row as hittable.
        let top = inTaskList
            ? (app.webViews.buttons["할 일 분류 필터"].firstMatch.frame.maxY - limits.minY) / limits.height + 0.04
            : 0.10
        let upper = max(top + 0.04, 0.38)
        let lower: CGFloat = inTaskList ? 0.78 : 0.72
        let x: CGFloat = inTaskList ? 0.07 : 0.53
        for _ in 0..<12 {
            let y = (button.frame.midY - limits.minY) / limits.height
            if y > top && y < 0.82 && button.isHittable {
                button.tap()
                return
            }
            let downward = y >= 0.82
            let start = app.coordinate(withNormalizedOffset: CGVector(dx: x, dy: downward ? lower : upper))
            let end = app.coordinate(withNormalizedOffset: CGVector(dx: x, dy: downward ? upper : lower))
            start.press(forDuration: 0.1, thenDragTo: end, withVelocity: .slow, thenHoldForDuration: 0.15)
        }
        XCTFail("Control outside the content viewport: \(button). \(app.debugDescription)")
    }

    private func attachScreen(_ name: String) {
        let attachment = XCTAttachment(screenshot: app.screenshot())
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
    }

    private func replyToConfirmation(accept: Bool) {
        let alert = app.alerts.firstMatch
        XCTAssertTrue(alert.waitForExistence(timeout: 10), app.debugDescription)
        let labels = accept ? ["OK", "Ok", "Yes", "확인", "예"] : ["Cancel", "No", "취소", "아니요"]
        let button = alert.buttons.matching(NSPredicate(format: "label IN %@", labels)).firstMatch
        XCTAssertTrue(button.exists, alert.debugDescription)
        button.tap()
    }

    private func selectAppearance(_ label: String) {
        // WKWebView exposes the aria-pressed controls as switches.
        let toggle = app.webViews.switches[label].firstMatch
        tapContent(toggle)
        let selected = XCTNSPredicateExpectation(predicate: NSPredicate { _, _ in
            (toggle.value as? String) == "1" || (toggle.value as? NSNumber)?.boolValue == true
        }, object: nil)
        XCTAssertEqual(XCTWaiter.wait(for: [selected], timeout: 8), .completed, label)
    }

    private func verifyNativeTabTargets() {
        let bar = app.tabBars["주요 화면"].firstMatch
        XCTAssertTrue(bar.waitForExistence(timeout: 12))
        XCTAssertGreaterThanOrEqual(bar.frame.height, 46)
        // The items share the capsule's height. A shorter item means the bar is
        // compressed, which clips its labels and leaves a dead strip below.
        // Then probe two points 44 pt apart inside each item.
        for offset in [CGFloat(1), CGFloat(45)] {
            for item in ["기록", "프로젝트", "설정", "홈"] {
                let button = bar.buttons.matching(NSPredicate(format: "label == %@", item)).firstMatch
                XCTAssertTrue(button.isHittable, item)
                XCTAssertGreaterThanOrEqual(button.frame.width, 44, item)
                XCTAssertGreaterThanOrEqual(button.frame.height, 44, "\(item) in \(bar.frame)")
                XCTAssertFalse(button.isSelected, item)
                let dx = (button.frame.midX - bar.frame.minX) / bar.frame.width
                let dy = offset / bar.frame.height
                bar.coordinate(withNormalizedOffset: CGVector(dx: dx, dy: dy)).tap()
                XCTAssertTrue(button.wait(for: \.isSelected, toEqual: true, timeout: 8), "\(item) at \(offset) pt")
            }
        }
    }

    func testNativeTabBarAndLightDarkAppearance() {
        app.launch()
        tab("설정")
        for (label, name) in [("화이트", "Light"), ("다크", "Dark")] {
            selectAppearance(label)
            tab("홈")
            XCTAssertTrue(homeCaptureAction.waitForExistence(timeout: 10), app.debugDescription)
            XCTAssertTrue(homeCaptureAction.isHittable, app.debugDescription)
            verifyNativeTabTargets()
            XCTAssertTrue(app.webViews.staticTexts["지금 확인하고, 바로 시작하세요."].firstMatch.waitForExistence(timeout: 12))
            attachScreen("iOS 27 Home " + name)
            tab("설정")
        }
        selectAppearance("시스템")
        tab("프로젝트")
        XCTAssertTrue(app.buttons["새 프로젝트"].firstMatch.waitForExistence(timeout: 10), app.debugDescription)
        tab("기록")
        XCTAssertTrue(app.buttons["이전 달"].firstMatch.waitForExistence(timeout: 10), app.debugDescription)
    }

    func testCancellingPastDateThenConfirmingOpensBackfill() {
        app.launch()
        tab("기록")
        tapContent(app.buttons["이전 달"].firstMatch)
        let past = app.webViews.switches.matching(NSPredicate(format: "label CONTAINS %@", " · 일정 ")).element(boundBy: 14)
        tapContent(past)
        let backfill = app.buttons["누락 보강"].firstMatch
        tapContent(backfill)
        replyToConfirmation(accept: false)
        let close = app.webViews.buttons["닫기"].firstMatch
        XCTAssertFalse(close.exists, app.debugDescription)
        tapContent(backfill)
        replyToConfirmation(accept: true)
        XCTAssertTrue(close.waitForExistence(timeout: 10), app.debugDescription)
        close.tap()
    }

    func testCancellingTaskDeletionKeepsUnsavedEdit() {
        app.launch()
        let fixture = "Cancel deletion fixture"
        capture(memo: false, text: fixture)
        app.launch()
        tab("기록")
        tapContent(app.webViews.descendants(matching: .any).matching(identifier: "할 일").firstMatch)
        let searchField = app.webViews.searchFields["할 일 검색"].firstMatch
        let search = searchField.exists ? searchField : app.webViews.textFields["할 일 검색"].firstMatch
        tapContent(search)
        search.typeText(fixture)
        XCTAssertEqual(search.value as? String, fixture)
        let done = app.toolbars.buttons.matching(NSPredicate(format: "label IN %@", ["Done", "완료"])).firstMatch
        if done.exists && done.isHittable { done.tap() }
        tapContent(app.buttons["설명 · 하위 항목 · 반복 설정"].firstMatch, inTaskList: true)
        let draft = app.webViews.textFields["새 하위 항목"].firstMatch
        tapContent(draft, inTaskList: true)
        draft.typeText("Keep this draft")
        if done.exists && done.isHittable { done.tap() }
        let remove = app.buttons["할 일 삭제"].firstMatch
        tapContent(remove, inTaskList: true)
        replyToConfirmation(accept: false)
        XCTAssertEqual(draft.value as? String, "Keep this draft", app.debugDescription)
        tapContent(remove, inTaskList: true)
        replyToConfirmation(accept: true)
        let removed = XCTNSPredicateExpectation(predicate: NSPredicate(format: "exists == false"), object: remove)
        XCTAssertEqual(XCTWaiter.wait(for: [removed], timeout: 12), .completed, app.debugDescription)
    }

    // A synthesized Home press leaves the app on screen on the iPhone Duo
    // simulator. Opening and closing another app returns to the Home Screen on
    // every model, with COTEK still running behind it.
    private func showHomeScreen() {
        if app.state == .runningForeground {
            let other = XCUIApplication(bundleIdentifier: "com.yeonsik.smokehost")
            other.launch()
            other.terminate()
        }
        let left = XCTNSPredicateExpectation(predicate: NSPredicate { _, _ in
            self.app.state != .runningForeground
        }, object: nil)
        XCTAssertEqual(XCTWaiter.wait(for: [left], timeout: 15), .completed, "COTEK stayed in the foreground")
    }

    private func selectHomeAction(_ identifier: String, label: String) {
        showHomeScreen()
        let springboard = XCUIApplication(bundleIdentifier: "com.apple.springboard")
        let icon = springboard.icons.matching(NSPredicate(format: "label == %@", "COTEK")).firstMatch
        // The icon already exists while the closing app still covers it. Let that
        // animation finish before looking on the next page, and come back if the
        // swipe went past the last page into the App Library.
        func iconIsReady(within timeout: TimeInterval) -> Bool {
            let tappable = XCTNSPredicateExpectation(predicate: NSPredicate { _, _ in
                icon.exists && icon.isHittable
            }, object: nil)
            return XCTWaiter.wait(for: [tappable], timeout: timeout) == .completed
        }
        var ready = iconIsReady(within: 20)
        for backwards in [false, true, true] where !ready {
            if backwards { springboard.swipeRight() } else { springboard.swipeLeft() }
            ready = iconIsReady(within: 5)
        }
        XCTAssertTrue(ready, springboard.debugDescription)
        icon.press(forDuration: 1.2)
        let action = springboard.buttons[identifier].firstMatch
        XCTAssertTrue(action.waitForExistence(timeout: 20), "Missing SpringBoard action \(identifier)")
        XCTAssertEqual(action.label, label)
        action.tap()
        // SpringBoard can take a full animation timeout on a loaded CI host.
        // Only the shortcut may bring the app back to the foreground.
        XCTAssertTrue(app.wait(for: .runningForeground, timeout: 75), "Shortcut did not foreground the app: \(identifier)")
    }

    func testSpringBoardQuickCaptureAndTodayActions() {
        app.launch()
        XCTAssertTrue(homeCaptureAction.waitForExistence(timeout: 35), app.debugDescription)
        selectHomeAction("com.yeonsik.note.quick-capture", label: "빠른 입력")
        let field = app.webViews.descendants(matching: .any).matching(identifier: "할 일 입력").firstMatch
        XCTAssertTrue(field.waitForExistence(timeout: 15), app.debugDescription)
        let homeTab = app.tabBars.buttons.matching(NSPredicate(format: "label == %@", "홈")).firstMatch
        let unobstructed = XCTNSPredicateExpectation(predicate: NSPredicate { _, _ in
            !homeTab.exists || !homeTab.isHittable
        }, object: nil)
        XCTAssertEqual(XCTWaiter.wait(for: [unobstructed], timeout: 5), .completed, app.debugDescription)
        app.terminate()
        selectHomeAction("com.yeonsik.note.today-records", label: "오늘 기록")
        XCTAssertTrue(app.webViews.staticTexts["오늘 일정"].firstMatch.waitForExistence(timeout: 20), app.debugDescription)
    }

    func testReopensLastRecordsSectionWhenEnabled() {
        app.launch()
        tab("설정")
        let resume = app.webViews.descendants(matching: .any).matching(identifier: "마지막 화면으로 다시 열기").firstMatch
        tapInSettings(resume)
        tab("기록")
        tapContent(app.webViews.descendants(matching: .any).matching(identifier: "메모").firstMatch)
        let addNote = app.buttons["메모 추가"].firstMatch
        XCTAssertTrue(addNote.waitForExistence(timeout: 10), app.debugDescription)
        app.terminate()
        app.launch()
        XCTAssertTrue(addNote.waitForExistence(timeout: 30), app.debugDescription)
        tab("설정")
        tapInSettings(resume)
        tab("기록")
        app.terminate()
        app.launch()
        let home = app.tabBars.buttons.matching(NSPredicate(format: "label == %@", "홈")).firstMatch
        XCTAssertTrue(home.waitForExistence(timeout: 30), app.debugDescription)
        XCTAssertTrue(home.isSelected, app.debugDescription)
    }

    // The simulator's Files UI may restore its last folder or open at Recents.
    // Resolve items by visible file-provider labels instead of absolute host paths.
    private func pickerItem(_ names: [String]) -> XCUIElement {
        let matches = names.map { NSPredicate(format: "label == %@ OR label BEGINSWITH %@", $0, $0 + ",") }
        return app.descendants(matching: .any).matching(NSCompoundPredicate(orPredicateWithSubpredicates: matches))
            .allElementsBoundByIndex.first(where: { $0.isHittable }) ??
            app.descendants(matching: .any).matching(NSCompoundPredicate(orPredicateWithSubpredicates: matches)).firstMatch
    }

    private func openFixtureFolder() {
        for _ in 0..<9 {
            if app.navigationBars["Parity Vault"].exists ||
                app.navigationBars.staticTexts["Parity Vault"].exists ||
                pickerItem(["Parity fixture", "Parity fixture.txt"]).exists { return }
            let folder = pickerItem(["Parity Vault"])
            if folder.exists && folder.isHittable { folder.tap(); continue }
            let fixture = pickerItem(["Personal OS Fixtures"])
            if fixture.exists && fixture.isHittable { fixture.tap(); continue }
            let local = pickerItem(["On My iPhone", "나의 iPhone", "나의 아이폰"])
            if local.exists && local.isHittable { local.tap(); continue }
            let browse = app.buttons.matching(NSPredicate(format: "label IN %@", ["Browse", "둘러보기", "탐색", "Back", "뒤로"])).firstMatch
            if browse.exists && browse.isHittable { browse.tap(); continue }
            let browseTab = app.tabBars.buttons.matching(NSPredicate(format: "label IN %@", ["Browse", "둘러보기", "탐색"])).firstMatch
            if browseTab.exists && browseTab.isHittable { browseTab.tap(); continue }
            // In a nested location Files labels its leading navigation button with the parent folder.
            let parent = app.navigationBars.buttons.allElementsBoundByIndex.first { button in
                button.isHittable && button.frame.midX < app.frame.width * 0.22 &&
                    !["Cancel", "취소", "Close", "닫기"].contains(button.label)
            }
            if let parent = parent { parent.tap(); continue }
            break
        }
        XCTFail("Could not navigate to the synthetic Files folder. \(app.debugDescription)")
    }

    func testVaultBookmarkAndMarkdownSaveToFiles() {
        let fixture = XCUIApplication(bundleIdentifier: "com.yeonsik.smokehost")
        fixture.launch()
        fixture.terminate()
        app.launch()
        tab("설정")
        let choose = openFolderPicker(app.buttons["폴더 선택"].firstMatch)
        openFixtureFolder()
        XCTAssertTrue(choose.wait(for: \.isEnabled, toEqual: true, timeout: 12), "Files did not enable folder selection")
        choose.tap()
        let allow = app.alerts.buttons.matching(NSPredicate(format: "label IN %@", ["Allow", "허용", "Open", "열기"])).firstMatch
        if allow.waitForExistence(timeout: 2) { allow.tap() }
        let path = app.webViews.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", "Parity Vault")).firstMatch
        XCTAssertTrue(path.waitForExistence(timeout: 12), app.debugDescription)
        app.terminate()

        app.launch()
        tab("설정")
        XCTAssertTrue(path.waitForExistence(timeout: 12), app.debugDescription)
        tapInSettings(app.buttons["문서 갱신"].firstMatch)
        tab("기록")
        tapContent(app.webViews.descendants(matching: .any).matching(identifier: "건강").firstMatch)
        tapContent(app.buttons["출력"].firstMatch)
        tapContent(app.buttons["파일 저장"].firstMatch)
        let saveToFiles = app.descendants(matching: .any).matching(NSPredicate(format: "label IN %@", ["Save to Files", "파일에 저장"])).firstMatch
        // The compact share sheet initially hides some activities below the bottom edge.
        for _ in 0..<3 {
            if saveToFiles.waitForExistence(timeout: 2) && saveToFiles.isHittable { break }
            let bottom = app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.88))
            let top = app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.36))
            bottom.press(forDuration: 0.1, thenDragTo: top)
        }
        XCTAssertTrue(saveToFiles.exists && saveToFiles.isHittable, app.debugDescription)
        saveToFiles.tap()
        let save = app.navigationBars.buttons.matching(NSPredicate(format: "label IN %@", ["Save", "저장"])).firstMatch
        XCTAssertTrue(save.waitForExistence(timeout: 75), "Files save dialog did not appear")
        openFixtureFolder()
        XCTAssertTrue(save.wait(for: \.isEnabled, toEqual: true, timeout: 12), "Files did not enable saving")
        save.tap()
        let closed = XCTNSPredicateExpectation(predicate: NSPredicate(format: "exists == false"), object: save)
        XCTAssertEqual(XCTWaiter.wait(for: [closed], timeout: 12), .completed, app.debugDescription)
    }
}
