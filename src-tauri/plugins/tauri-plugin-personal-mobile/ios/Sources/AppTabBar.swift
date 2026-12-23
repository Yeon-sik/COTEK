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
    private weak var material: UIVisualEffectView?
    private weak var webview: WKWebView?
    private var tabs: [Tab] = []
    private var requestedVisible = false
    private var keyboardVisible = false

    func apply(_ state: State, to webview: WKWebView) {
        let host = webview.superview ?? webview
        if self.webview !== webview || material?.superview !== host { install(in: host, above: webview) }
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
        material?.removeFromSuperview()
        self.webview = webview
        let background: UIVisualEffectView
        #if compiler(>=6.2)
        if #available(iOS 26.0, *) {
            background = UIVisualEffectView(effect: UIGlassEffect(style: .regular))
        } else {
            background = legacyMaterial()
        }
        #else
        background = legacyMaterial()
        #endif
        let appearance = UITabBarAppearance()
        appearance.configureWithTransparentBackground()
        bar.standardAppearance = appearance
        if #available(iOS 15.0, *) { bar.scrollEdgeAppearance = appearance }
        bar.tintColor = .systemBlue
        bar.itemPositioning = .fill
        bar.delegate = self
        bar.accessibilityLabel = "주요 화면"
        background.translatesAutoresizingMaskIntoConstraints = false
        bar.translatesAutoresizingMaskIntoConstraints = false
        // Keep the UIKit controls alongside WebKit's accessibility tree and below any subsequent window.
        if host === webview {
            host.addSubview(background)
        } else {
            host.insertSubview(background, aboveSubview: webview)
        }
        background.contentView.addSubview(bar)
        let edges = webview.safeAreaLayoutGuide
        let width = background.widthAnchor.constraint(equalTo: edges.widthAnchor, constant: -24)
        width.priority = .defaultHigh
        NSLayoutConstraint.activate([
            width, background.widthAnchor.constraint(lessThanOrEqualToConstant: 560),
            background.centerXAnchor.constraint(equalTo: edges.centerXAnchor),
            background.bottomAnchor.constraint(equalTo: edges.bottomAnchor, constant: -6),
            background.heightAnchor.constraint(equalToConstant: 56),
            bar.leadingAnchor.constraint(equalTo: background.contentView.leadingAnchor, constant: 6),
            bar.trailingAnchor.constraint(equalTo: background.contentView.trailingAnchor, constant: -6),
            bar.topAnchor.constraint(equalTo: background.contentView.topAnchor),
            bar.bottomAnchor.constraint(equalTo: background.contentView.bottomAnchor),
        ])
        material = background
        NotificationCenter.default.removeObserver(self)
        NotificationCenter.default.addObserver(self, selector: #selector(keyboardChanged(_:)), name: UIResponder.keyboardWillShowNotification, object: nil)
        NotificationCenter.default.addObserver(self, selector: #selector(keyboardChanged(_:)), name: UIResponder.keyboardWillHideNotification, object: nil)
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

    private func updateVisibility() { material?.isHidden = !requestedVisible || keyboardVisible }

    func tabBar(_ tabBar: UITabBar, didSelect item: UITabBarItem) {
        guard tabs.indices.contains(item.tag) else { return }
        webview?.evaluateJavaScript("window.dispatchEvent(new CustomEvent('personal-os-select-tab',{detail:\(item.tag)}))")
    }
}
