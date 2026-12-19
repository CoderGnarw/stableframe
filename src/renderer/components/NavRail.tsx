// Persistent navigation rail with platform-appropriate keyboard behavior.

import { useStore, type ViewId } from "../store/store";
import { Icon, type IconName } from "./icons";
import { DemoBadge } from "./ui";

interface NavEntry {
  id: ViewId;
  label: string;
  icon: IconName;
}

const NAV: { section: string; entries: NavEntry[] }[] = [
  {
    section: "Maintain",
    entries: [
      { id: "hub", label: "Gaming Hub", icon: "hub" },
      { id: "updates", label: "Updates", icon: "updates" },
      { id: "cleanup", label: "Cleanup", icon: "cleanup" },
    ],
  },
  {
    section: "Inspect",
    entries: [
      { id: "system", label: "System Overview", icon: "system" },
      { id: "activity", label: "Activity", icon: "activity" },
    ],
  },
  {
    section: "Configure",
    entries: [{ id: "settings", label: "Settings", icon: "settings" }],
  },
];

export function NavRail() {
  const view = useStore((state) => state.view);
  const setView = useStore((state) => state.setView);
  const info = useStore((state) => state.info);
  const updates = useStore((state) => state.updates);
  const games = useStore((state) => state.games);

  const availableUpdates = updates.filter(
    (item) => item.status === "available" || item.status === "downloaded" || item.status === "failed",
  ).length;
  const gameUpdates = games?.games.filter((game) => game.updateAvailable).length ?? 0;

  const badgeFor = (id: ViewId): number | null => {
    if (id === "updates") return availableUpdates > 0 ? availableUpdates : null;
    if (id === "hub") return gameUpdates > 0 ? gameUpdates : null;
    return null;
  };

  return (
    <nav className="nav-rail" aria-label="Main navigation">
      <div className="nav-brand">
        <span className="nav-brand-mark" aria-hidden="true">
          <Icon name="shield" size={17} />
        </span>
        <div>
          <div className="nav-brand-name">StableFrame</div>
          <div className="nav-brand-tag">Gaming PC maintenance</div>
        </div>
      </div>

      {NAV.map((group) => (
        <div key={group.section}>
          <div className="nav-section-label">{group.section}</div>
          <ul className="nav-list">
            {group.entries.map((entry) => {
              const badge = badgeFor(entry.id);
              return (
                <li key={entry.id}>
                  <button
                    type="button"
                    className={`nav-item ${view === entry.id ? "active" : ""}`.trim()}
                    onClick={() => setView(entry.id)}
                    aria-current={view === entry.id ? "page" : undefined}
                  >
                    <span className="nav-icon">
                      <Icon name={entry.icon} size={17} />
                    </span>
                    <span className="nav-label">{entry.label}</span>
                    {badge ? (
                      <span className="nav-badge" aria-label={`${badge} available`}>
                        {badge}
                      </span>
                    ) : null}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ))}

      <div className="nav-footer">
        {info?.demo ? <DemoBadge /> : null}
        <span className="nav-version">
          StableFrame v{info?.appVersion ?? "0.1.0"} · open source
        </span>
      </div>
    </nav>
  );
}
