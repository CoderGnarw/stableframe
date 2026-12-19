// App shell: layout, view switching, onboarding gate, theme and motion
// application, and global event handling.

import { useEffect } from "react";
import { useStore, type ViewId } from "./store/store";
import { getApi } from "./api/bridge";
import { NavRail } from "./components/NavRail";
import { TopBar } from "./components/TopBar";
import { Toasts } from "./components/Toasts";
import { Onboarding } from "./components/Onboarding";
import { GamingHub } from "./views/GamingHub";
import { SystemOverviewView } from "./views/SystemOverview";
import { Updates } from "./views/Updates";
import { Cleanup } from "./views/Cleanup";
import { Activity } from "./views/Activity";
import { Settings } from "./views/Settings";

function renderView(view: ViewId) {
  switch (view) {
    case "hub":
      return <GamingHub />;
    case "system":
      return <SystemOverviewView />;
    case "updates":
      return <Updates />;
    case "cleanup":
      return <Cleanup />;
    case "activity":
      return <Activity />;
    case "settings":
      return <Settings />;
    default:
      return <GamingHub />;
  }
}

export function App() {
  const ready = useStore((state) => state.ready);
  const view = useStore((state) => state.view);
  const onboardingComplete = useStore((state) => state.onboardingComplete);
  const settings = useStore((state) => state.settings);
  const init = useStore((state) => state.init);

  useEffect(() => {
    void init();
    const off = getApi().subscribe((event) => {
      if (event.type === "menu:action" && event.action === "check-updates") {
        void useStore.getState().checkUpdates();
      }
    });
    return off;
  }, [init]);

  // Apply theme and motion preferences to the document.
  useEffect(() => {
    const theme = settings?.appearance.theme ?? "dark";
    const motion = settings?.appearance.motion ?? "full";
    const root = document.documentElement;

    const applyTheme = (resolved: "dark" | "light") => {
      root.dataset.theme = resolved;
    };

    if (theme === "system") {
      const media = window.matchMedia("(prefers-color-scheme: light)");
      applyTheme(media.matches ? "light" : "dark");
      const listener = (event: MediaQueryListEvent) => applyTheme(event.matches ? "light" : "dark");
      media.addEventListener("change", listener);
      return () => media.removeEventListener("change", listener);
    }
    applyTheme(theme);
    root.dataset.motion = motion;
    return undefined;
  }, [settings?.appearance.theme, settings?.appearance.motion]);

  // Motion preference also lives on the root before settings load.
  useEffect(() => {
    document.documentElement.dataset.motion = settings?.appearance.motion ?? "full";
  }, [settings?.appearance.motion]);

  if (!ready) {
    return (
      <div className="empty-state" style={{ height: "100vh", justifyContent: "center" }}>
        <span className="nav-brand-mark" style={{ width: 42, height: 42 }} aria-hidden="true">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 3 4 6v6c0 4.4 3.4 8.4 8 9.5 4.6-1.1 8-5.1 8-9.5V6l-8-3Z" />
          </svg>
        </span>
        <div className="empty-title">Starting StableFrame</div>
        <div className="small muted">Loading local settings and capabilities</div>
      </div>
    );
  }

  if (!onboardingComplete) {
    return <Onboarding />;
  }

  return (
    <div className="app-shell">
      <NavRail />
      <div className="main-column">
        <TopBar />
        <main className="view-container" id="main-content">
          <div key={view} className="view-enter">
            {renderView(view)}
          </div>
        </main>
      </div>
      <Toasts />
    </div>
  );
}
