import UIKit
import WebKit

// React owns the routes; UIKit owns the iPhone tab bar's material, symbols, touch and VoiceOver.
@MainActor
final class AppTabBar: NSObject, UITabBarDelegate {
    struct Tab: Decodable, Equatable {
        let id: String
        let title: String
        let symbol: String
    }

    struct State: Decodable {
        let tabs: [Tab]
        let selected: String
        let visible: Bool
        let appearance: String
    }

    private let bar = UITabBar()
    private weak var surface: UIView?
    private weak var webview: WKWebView?
    private var placement: [NSLayoutConstraint] = []
    private var tabs: [Tab] = []
    private var requestedVisible = false
    private var keyboardVisible = false

    func apply(_ state: State, to webview: WKWebView) {
        let host = webview.superview ?? webview
        if self.webview !== webview || surface?.superview !== host { install(in: host, above: webview) }
        if tabs != state.tabs {
            tabs = state.tabs
            bar.items = tabs.enumerated().map { index, tab in
                let item = UITabBarItem(title: tab.title, image: UIImage(systemName: tab.symbol), tag: index)
                item.selectedImage = UIImage(systemName: tab.symbol + ".fill") ?? item.image
                item.accessibilityIdentifier = "tab-" + tab.id
                item.accessibilityLabel = tab.title
                return item
            }
        }
        if let index = tabs.firstIndex(where: { $0.id == state.selected }) {
            bar.selectedItem = bar.items?[index]
        }
        let style: UIUserInterfaceStyle = state.appearance == "dark" ? .dark : state.appearance == "light" ? .light : .unspecified
        webview.window?.overrideUserInterfaceStyle = style
        requestedVisible = state.visible
        updateVisibility()
    }

    private func install(in host: UIView, above webview: WKWebView) {
        surface?.removeFromSuperview()
        bar.removeFromSuperview()
        NSLayoutConstraint.deactivate(placement)
        self.webview = webview
        bar.tintColor = .systemBlue
        bar.delegate = self
        bar.accessibilityLabel = "주요 화면"
        bar.translatesAutoresizingMaskIntoConstraints = false
        #if compiler(>=6.2)
        if #available(iOS 26.0, *) {
            installFloating(in: host, above: webview)
        } else {
            installLegacy(in: host, above: webview)
        }
        #else
        installLegacy(in: host, above: webview)
        #endif
        NSLayoutConstraint.activate(placement)
        NotificationCenter.default.removeObserver(self)
        NotificationCenter.default.addObserver(self, selector: #selector(keyboardChanged(_:)), name: UIResponder.keyboardWillShowNotification, object: nil)
        NotificationCenter.default.addObserver(self, selector: #selector(keyboardChanged(_:)), name: UIResponder.keyboardWillHideNotification, object: nil)
    }

    // Keep the UIKit controls alongside WebKit's accessibility tree and below any subsequent window.
    private func add(_ view: UIView, to host: UIView, above webview: WKWebView) {
        if host === webview {
            host.addSubview(view)
        } else {
            host.insertSubview(view, aboveSubview: webview)
        }
        surface = view
    }

    // Since iOS 26 the bar draws its own glass capsule and keeps a margin below
    // it, inside its bounds. A fixed 56 pt frame squeezed that capsule to about
    // 35 pt, cutting off the labels and the lower part of the touch targets.
    // Pin the bar to the screen edge and let UIKit choose its full height.
    private func installFloating(in host: UIView, above webview: WKWebView) {
        add(bar, to: host, above: webview)
        let edges = webview.safeAreaLayoutGuide
        let width = bar.widthAnchor.constraint(equalTo: edges.widthAnchor)
        width.priority = .defaultHigh
        placement = [
            width, bar.widthAnchor.constraint(lessThanOrEqualToConstant: 560),
            bar.centerXAnchor.constraint(equalTo: edges.centerXAnchor),
            bar.bottomAnchor.constraint(equalTo: webview.bottomAnchor),
            bar.heightAnchor.constraint(greaterThanOrEqualToConstant: 83),
        ]
    }

    private func installLegacy(in host: UIView, above webview: WKWebView) {
        let appearance = UITabBarAppearance()
        appearance.configureWithTransparentBackground()
        bar.standardAppearance = appearance
        if #available(iOS 15.0, *) { bar.scrollEdgeAppearance = appearance }
        bar.itemPositioning = .fill
        let background = legacyMaterial()
        background.translatesAutoresizingMaskIntoConstraints = false
        add(background, to: host, above: webview)
        background.contentView.addSubview(bar)
        let edges = webview.safeAreaLayoutGuide
        let width = background.widthAnchor.constraint(equalTo: edges.widthAnchor, constant: -24)
        width.priority = .defaultHigh
        placement = [
            width, background.widthAnchor.constraint(lessThanOrEqualToConstant: 560),
            background.centerXAnchor.constraint(equalTo: edges.centerXAnchor),
            background.bottomAnchor.constraint(equalTo: edges.bottomAnchor, constant: -6),
            background.heightAnchor.constraint(equalToConstant: 56),
            bar.leadingAnchor.constraint(equalTo: background.contentView.leadingAnchor, constant: 6),
            bar.trailingAnchor.constraint(equalTo: background.contentView.trailingAnchor, constant: -6),
            bar.topAnchor.constraint(equalTo: background.contentView.topAnchor),
            bar.bottomAnchor.constraint(equalTo: background.contentView.bottomAnchor),
        ]
    }

    private func legacyMaterial() -> UIVisualEffectView {
        let view = UIVisualEffectView(effect: UIBlurEffect(style: .systemChromeMaterial))
        view.layer.cornerRadius = 28
        view.clipsToBounds = true
        return view
    }

    @objc private func keyboardChanged(_ notification: Notification) {
        keyboardVisible = notification.name == UIResponder.keyboardWillShowNotification
        updateVisibility()
    }

    private func updateVisibility() { surface?.isHidden = !requestedVisible || keyboardVisible }

    func tabBar(_ tabBar: UITabBar, didSelect item: UITabBarItem) {
        guard tabs.indices.contains(item.tag) else { return }
        webview?.evaluateJavaScript("window.dispatchEvent(new CustomEvent('personal-os-select-tab',{detail:\(item.tag)}))")
    }
}
