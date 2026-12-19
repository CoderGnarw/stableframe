// Top bar: current view label, offline indicator, and global actions.

import { useStore, type ViewId } from "../store/store";
import { Icon } from "./icons";
import { Button, DemoBadge, Spinner } from "./ui";

const TITLES: Record<ViewId, string> = {
  hub: "Gaming Hub",
  system: "System Overview",
  updates: "Updates",
  cleanup: "Cleanup",
  activity: "Activity",
  settings: "Settings",
};

export function TopBar() {
  const view = useStore((state) => state.view);
  const net = useStore((state) => state.net);
  const info = useStore((state) => state.info);
  const retryNetwork = useStore((state) => state.retryNetwork);
  const updateCheck = useStore((state) => state.updateCheck);
  const checkUpdates = useStore((state) => state.checkUpdates);
  const pushToast = useStore((state) => state.pushToast);
  const saveSettings = useStore((state) => state.saveSettings);

  const offline = net.state === "offline";

  return (
    <header className="topbar">
      <div className="topbar-left">
        <span className="topbar-crumb">StableFrame</span>
        <span className="dim" aria-hidden="true">
          /
        </span>
        <strong aria-current="page">{TITLES[view]}</strong>
        {info?.demo ? (
          <>
            <DemoBadge />
            <Button
              variant="ghost"
              size="sm"
              onClick={() => void saveSettings({ demoMode: false })}
              aria-label="Switch from demo data to live system data"
            >
              Use live data
            </Button>
          </>
        ) : null}
      </div>

      <div className="topbar-right">
        {offline ? (
          <span className="offline-badge" role="status">
            <Icon name="offline" size={13} />
            Offline
            <Button
              variant="ghost"
              size="sm"
              onClick={() => void retryNetwork()}
              aria-label="Retry connection"
            >
              Retry
            </Button>
          </span>
        ) : (
          <span className="row small muted" aria-label="Connection online">
            <span className="online-dot" aria-hidden="true" />
            Online
          </span>
        )}

        <Button
          variant="primary"
          size="sm"
          icon="scan"
          loading={updateCheck.running}
          disabled={offline}
          title={offline ? "Update checks need a connection" : "Check games, apps, OS, and drivers"}
          onClick={() => {
            if (offline) {
              pushToast({
                kind: "warning",
                title: "Offline",
                detail: "Update checks need a connection. Local scans still work.",
              });
              return;
            }
            void checkUpdates();
          }}
        >
          {updateCheck.running ? (
            <span className="row small">
              <Spinner />
              {Math.round(updateCheck.percent)}%
            </span>
          ) : (
            "Check for updates"
          )}
        </Button>
      </div>
    </header>
  );
}
