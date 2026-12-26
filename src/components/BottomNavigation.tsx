import { CalendarDays, FolderKanban, House, Settings } from "lucide-react";
import { useEffect, useRef } from "react";
import { getPlatformCapabilities } from "@personal-os/platform/capabilities";
import { invoke } from "@tauri-apps/api/core";
import { APP_TAB_LABELS, type AppTab } from "../app/navigation";

interface BottomNavigationProps {
  activeTab: AppTab;
  onChangeTab: (tab: AppTab) => void;
}

const tabs = [
  { tab: "home", icon: House, symbol: "house" },
  { tab: "records", icon: CalendarDays, symbol: "calendar" },
  { tab: "projects", icon: FolderKanban, symbol: "folder" },
  { tab: "settings", icon: Settings, symbol: "gearshape" },
] as const;

const nativeItems = tabs.map(({ tab, symbol }) => ({ id: tab, title: APP_TAB_LABELS[tab], symbol }));

export function BottomNavigation({ activeTab, onChangeTab }: BottomNavigationProps) {
  const navigation = useRef<HTMLElement>(null);
  const onSelect = useRef(onChangeTab);
  useEffect(() => { onSelect.current = onChangeTab; }, [onChangeTab]);
  useEffect(() => {
    const nav = navigation.current;
    if (!nav || !getPlatformCapabilities().isIOS) return;
    let live = true;
    let latest = "";
    let queue = Promise.resolve();

    function refresh() {
      if (!nav) return;
      const state = {
        tabs: nativeItems,
        selected: nav.dataset.selection,
        visible: document.visibilityState !== "hidden" && !document.querySelector('[aria-modal="true"],dialog[open]'),
        appearance: document.documentElement.dataset.themeMode ?? "system",
      };
      const signature = JSON.stringify(state);
      if (signature === latest) return;
      latest = signature;
      // Coalesce changes while the previous UIKit update crosses the native bridge.
      queue = queue.then(async () => {
        if (!live || latest !== signature) return;
        try {
          await invoke("plugin:personal-mobile|set_tab_bar", state);
          if (live) nav.dataset.native = "true";
        } catch {
          if (live) delete nav.dataset.native;
        }
      });
    }

    function select(event: Event) {
      const index: unknown = (event as CustomEvent).detail;
      if (typeof index === "number" && Number.isInteger(index) && tabs[index]) onSelect.current(tabs[index].tab);
    }

    const observer = new MutationObserver(refresh);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-modal", "open", "data-selection"] });
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme-mode"] });
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("personal-os-select-tab", select);
    refresh();
    return () => {
      live = false;
      observer.disconnect();
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("personal-os-select-tab", select);
      delete nav.dataset.native;
      // A React restart can replace this instance in the same turn.
      void queue.then(() => {
        if (!document.querySelector(".os-bottom-navigation")) {
          return invoke("plugin:personal-mobile|set_tab_bar", {
            tabs: nativeItems, selected: "", visible: false, appearance: document.documentElement.dataset.themeMode ?? "system",
          }).catch(() => undefined);
        }
      });
    };
  }, []);

  return (
    <nav ref={navigation} className="os-bottom-navigation" aria-label="주요 화면" data-selection={activeTab}>
      {tabs.map(({ tab, icon: Icon }) => (
        <button
          key={tab}
          type="button"
          className="os-bottom-navigation-item"
          aria-current={activeTab === tab ? "page" : undefined}
          onClick={() => onChangeTab(tab)}
        >
          <Icon className="h-5 w-5" aria-hidden="true" />
          <span>{APP_TAB_LABELS[tab]}</span>
        </button>
      ))}
    </nav>
  );
}
