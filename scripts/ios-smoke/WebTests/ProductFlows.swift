import UIKit
import UserNotifications
import WebKit
import XCTest

@MainActor
final class ProductFlows: XCTestCase {
    private func findWebView(_ view: UIView) -> WKWebView? {
        if let web = view as? WKWebView { return web }
        for child in view.subviews {
            if let web = findWebView(child) { return web }
        }
        return nil
    }

    private func productView() async throws -> WKWebView {
        XCTAssertEqual(Bundle.main.bundleIdentifier, "com.yeonsik.note")
        let deadline = Date().addingTimeInterval(40)
        var main: WKWebView?
        while main == nil && Date() < deadline {
            let sceneWindows = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.flatMap { $0.windows }
            let windows = sceneWindows.isEmpty ? UIApplication.shared.windows : sceneWindows
            for window in windows {
                guard let candidate = findWebView(window),
                      (try? await candidate.evaluateJavaScript("!!document.querySelector('[aria-label=\"주요 화면\"]')")) as? Bool == true else { continue }
                main = candidate
                break
            }
            if main == nil { try await Task.sleep(nanoseconds: 100_000_000) }
        }
        return try XCTUnwrap(main, "The archived Personal OS app did not render its main WKWebView")
    }

    private func runFlow(_ name: String) async throws {
        print("[ProductFlows] phase=\(name) waiting for WebView")
        let web = try await productView()
        let resource = try XCTUnwrap(Bundle(for: ProductFlows.self).url(forResource: "flows", withExtension: "js"))
        let source = try String(contentsOf: resource, encoding: .utf8)
        let result: Any?
        do {
            result = try await web.callAsyncJavaScript(source, arguments: ["flow": name], in: nil, contentWorld: .page)
        } catch {
            // WebKit exception messages can include page data. Keep just the numeric error code.
            throw flowFailure("phase=\(name) WebKit code=\((error as NSError).code)")
        }
        guard result as? String == name else {
            let detail = (result as? [String: String])?["failure"] ?? "unexpected script result"
            throw flowFailure("phase=\(name) \(detail)")
        }
        print("[ProductFlows] phase=\(name) completed")
    }

    private func flowFailure(_ detail: String) -> NSError {
        print("[ProductFlows] \(detail)")
        return NSError(domain: "PersonalOSWebTests", code: 1, userInfo: [NSLocalizedDescriptionKey: detail])
    }

    func testSomaAccountForms() async throws {
        let web = try await productView()
        let window = try XCTUnwrap(web.window)
        // Only capture the clean fixture before any test credentials or records exist.
        for phase in ["somaLanding", "somaEmail", "somaInvite", "somaDevice"] {
            try await runFlow(phase)
            try await Task.sleep(nanoseconds: 400_000_000)
            let empty = try await web.evaluateJavaScript(
                "Array.from(document.querySelectorAll('dialog.soma-dialog input')).every(input => !input.value)"
            )
            guard empty as? Bool == true else { throw flowFailure("phase=soma unexpected input") }
            let screen = UIGraphicsImageRenderer(bounds: window.bounds).image { _ in
                window.drawHierarchy(in: window.bounds, afterScreenUpdates: true)
            }
            let screenshot = XCTAttachment(image: screen)
            screenshot.name = "iOS 27 " + phase
            screenshot.lifetime = .keepAlways
            add(screenshot)
        }
        try await runFlow("soma")
    }

    func testMemoAndTaskEditsCompletionAndDeletion() async throws { try await runFlow("records") }
    func testTaskPlanningRecurrenceAndReorder() async throws { try await runFlow("planning") }
    func testCalendarHealthAndAppearance() async throws { try await runFlow("overview") }
    func testProjectWorkspaceAndWorkstreamEdits() async throws { try await runFlow("projects") }
    func testPrepareNotificationTime() async throws { try await runFlow("notificationTime") }

    private func notificationRequests(phase: String, count: Int) async throws -> [UNNotificationRequest] {
        let deadline = Date().addingTimeInterval(15)
        var matching: [UNNotificationRequest] = []
        var total = 0
        repeat {
            let requests: [UNNotificationRequest] = await withCheckedContinuation { continuation in
                UNUserNotificationCenter.current().getPendingNotificationRequests { continuation.resume(returning: $0) }
            }
            total = requests.count
            matching = requests.filter { $0.content.body.contains("iOS native deadline fixture") }
            if matching.count == count { break }
            try await Task.sleep(nanoseconds: 150_000_000)
        } while Date() < deadline
        let detail = "phase=\(phase) expected=\(count) observed=\(matching.count) totalPending=\(total)"
        guard matching.count == count else { throw flowFailure(detail) }
        print("[ProductFlows] \(detail)")
        return matching
    }

    func testSystemNotificationRequestsAndTaskCompletion() async throws {
        try await runFlow("createDeadline")
        let requests = try await notificationRequests(phase: "schedule", count: 4)
        let expected = Set(["Personal OS · D-day", "Personal OS · D-1", "Personal OS · D-2", "Personal OS · D-3"])
        let observed = Set(requests.map { $0.content.title })
        guard observed == expected else {
            throw flowFailure("phase=titles expected=\(expected.count) observed=\(observed.count) " +
                              "matched=\(expected.intersection(observed).count) unexpected=\(observed.subtracting(expected).count)")
        }
        for (index, request) in requests.enumerated() {
            let phase = "phase=trigger request=\(index + 1)/\(requests.count)"
            guard let trigger = request.trigger as? UNTimeIntervalNotificationTrigger else {
                throw flowFailure("\(phase) expected time interval trigger")
            }
            guard !trigger.repeats else { throw flowFailure("\(phase) unexpected repeat") }
            guard let date = trigger.nextTriggerDate() else { throw flowFailure("\(phase) missing date") }
            guard date > Date() else { throw flowFailure("\(phase) date is not in the future") }
        }
        try await runFlow("completeDeadline")
        _ = try await notificationRequests(phase: "cancel", count: 0)
    }

    func testAccessibilityDynamicTypeResizesHome() async throws {
        let web = try await productView()
        let window = try XCTUnwrap(web.window)
        XCTAssertTrue(window.traitCollection.preferredContentSizeCategory.isAccessibilityCategory)
        let nativeSize = UIFont.preferredFont(forTextStyle: .body, compatibleWith: window.traitCollection).pointSize
        let size = try await web.evaluateJavaScript("parseFloat(getComputedStyle(document.documentElement).fontSize)")
        let cssSize = try XCTUnwrap(size as? NSNumber)
        XCTAssertEqual(cssSize.doubleValue, Double(nativeSize), accuracy: 1.0)
        let screen = UIGraphicsImageRenderer(bounds: window.bounds).image { _ in
            window.drawHierarchy(in: window.bounds, afterScreenUpdates: true)
        }
        let screenshot = XCTAttachment(image: screen)
        screenshot.name = "iOS 27 Home Accessibility Text"
        screenshot.lifetime = .keepAlways
        add(screenshot)
    }
}
