// Settings: scan preferences, cleanup defaults, excluded paths, update
// behavior, notifications, theme and motion, and privacy plus network
// details.

import { useEffect, useState, type ReactNode } from "react";
import type { MotionChoice, Settings as SettingsModel, ThemeChoice } from "../../shared/types";
import { validateExclusionPattern } from "../../shared/cleanup/exclusions";
import { Icon } from "../components/icons";
import {
  Button,
  Card,
  Chip,
  DemoBadge,
  ErrorBanner,
  InfoBanner,
  Segmented,
  Switch,
} from "../components/ui";
import { useStore } from "../store/store";
import { getApi, isElectron } from "../api/bridge";
import { hasNetOverride } from "../api/demoBridge";

function Row({
  title,
  description,
  control,
}: {
  title: string;
  description: string;
  control: ReactNode;
}) {
  return (
    <div className="settings-row">
      <div className="settings-row-text">
        <span className="settings-row-title">{title}</span>
        <span className="settings-row-desc">{description}</span>
      </div>
      <div className="settings-control">{control}</div>
    </div>
  );
}

export function Settings() {
  const settings = useStore((state) => state.settings);
  const saveSettings = useStore((state) => state.saveSettings);
  const info = useStore((state) => state.info);
  const categories = useStore((state) => state.cleanupCategories);
  const pushToast = useStore((state) => state.pushToast);
  const net = useStore((state) => state.net);

  const [excludedInput, setExcludedInput] = useState("");
  const [excludedError, setExcludedError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [netOverride, setNetOverrideState] = useState<"online" | "offline" | null>(null);

  useEffect(() => {
    const api = getApi();
    if (hasNetOverride(api)) setNetOverrideState(api.getNetOverride());
  }, []);

  if (!settings) {
    return (
      <div className="empty-state">
        <span className="spinner spinner-lg" role="status" aria-label="Loading settings" />
        <div className="empty-title">Loading settings</div>
      </div>
    );
  }

  const update = async (patch: Partial<SettingsModel>) => {
    setSaveError(null);
    try {
      await saveSettings(patch);
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "Settings were not saved.");
    }
  };

  const addExcludedPath = () => {
    const check = validateExclusionPattern(excludedInput);
    if (!check.ok) {
      setExcludedError(check.error ?? "Invalid path.");
      return;
    }
    if (settings.cleanup.excludedPaths.includes(check.pattern as string)) {
      setExcludedError("That path is already excluded.");
      return;
    }
    setExcludedError(null);
    setExcludedInput("");
    void update({
      cleanup: { ...settings.cleanup, excludedPaths: [...settings.cleanup.excludedPaths, check.pattern as string] },
    });
  };

  const removeExcludedPath = (pattern: string) => {
    void update({
      cleanup: {
        ...settings.cleanup,
        excludedPaths: settings.cleanup.excludedPaths.filter((entry) => entry !== pattern),
      },
    });
  };

  const setNetOverride = (value: "online" | "offline" | null) => {
    const api = getApi();
    if (!hasNetOverride(api)) return;
    api.setNetOverride(value);
    setNetOverrideState(value);
    pushToast({
      kind: "info",
      title: value === "offline" ? "Simulating offline mode" : "Simulation cleared",
      detail:
        value === "offline"
          ? "Update checks now pause while local features keep working."
          : "Connectivity follows the browser again.",
    });
  };

  return (
    <div className="stack" style={{ maxWidth: 900 }}>
      <div className="page-header">
        <div>
          <h1>Settings</h1>
          <p className="page-subtitle">
            Preferences are stored locally in a plain file. No settings or identifiers ever leave
            this device.
          </p>
        </div>
        {info?.demo ? <DemoBadge /> : null}
      </div>

      {saveError ? <ErrorBanner>{saveError}</ErrorBanner> : null}

      <Card className="settings-section">
        <div className="card-header">
          <span className="card-title">
            <Icon name="spark" size={15} />
            General
          </span>
        </div>
        <div className="settings-card-body">
          <Row
            title="Demo mode"
            description="StableFrame shows a labeled sample dataset and makes no system changes. Turn off to read real system information on this device."
            control={
              <Switch
                checked={settings.demoMode}
                label="Demo mode"
                onChange={(next) => void update({ demoMode: next })}
              />
            }
          />
          <Row
            title="Theme"
            description="Dark is the primary theme. Light uses the same layout and contrast rules."
            control={
              <Segmented<ThemeChoice>
                ariaLabel="Theme"
                value={settings.appearance.theme}
                options={[
                  { value: "dark", label: "Dark" },
                  { value: "light", label: "Light" },
                  { value: "system", label: "System" },
                ]}
                onChange={(next) => void update({ appearance: { ...settings.appearance, theme: next } })}
              />
            }
          />
          <Row
            title="Motion"
            description="Reduced shortens transitions. Off removes nonessential motion while keeping progress spinners."
            control={
              <Segmented<MotionChoice>
                ariaLabel="Motion"
                value={settings.appearance.motion}
                options={[
                  { value: "full", label: "Full" },
                  { value: "reduced", label: "Reduced" },
                  { value: "off", label: "Off" },
                ]}
                onChange={(next) => void update({ appearance: { ...settings.appearance, motion: next } })}
              />
            }
          />
        </div>
      </Card>

      <Card className="settings-section">
        <div className="card-header">
          <span className="card-title">
            <Icon name="scan" size={15} />
            Scan preferences
          </span>
        </div>
        <div className="settings-card-body">
          <Row
            title="Check for updates at launch"
            description="Off by default. When enabled, StableFrame queries only the categories you enable below."
            control={
              <Switch
                checked={settings.scan.autoCheckOnLaunch}
                label="Check for updates at launch"
                onChange={(next) => void update({ scan: { ...settings.scan, autoCheckOnLaunch: next } })}
              />
            }
          />
          <Row
            title="Check games"
            description="Reads local launcher manifests for update status."
            control={
              <Switch
                checked={settings.scan.games}
                label="Check games"
                onChange={(next) => void update({ scan: { ...settings.scan, games: next } })}
              />
            }
          />
          <Row
            title="Check applications"
            description="Uses the platform package source or app store available on this device."
            control={
              <Switch
                checked={settings.scan.apps}
                label="Check applications"
                onChange={(next) => void update({ scan: { ...settings.scan, apps: next } })}
              />
            }
          />
          <Row
            title="Check operating system"
            description="Uses the operating system's own update service where a documented interface exists."
            control={
              <Switch
                checked={settings.scan.os}
                label="Check operating system"
                onChange={(next) => void update({ scan: { ...settings.scan, os: next } })}
              />
            }
          />
          <Row
            title="Check drivers"
            description="Only trusted, documented driver feeds. Unsupported platforms show an explanation instead."
            control={
              <Switch
                checked={settings.scan.drivers}
                label="Check drivers"
                onChange={(next) => void update({ scan: { ...settings.scan, drivers: next } })}
              />
            }
          />
          <Row
            title="Check schedule"
            description="Manual means checks run only when you ask for them."
            control={
              <Segmented
                ariaLabel="Check schedule"
                value={settings.scan.schedule}
                options={[
                  { value: "manual", label: "Manual" },
                  { value: "daily", label: "Daily" },
                  { value: "weekly", label: "Weekly" },
                ]}
                onChange={(next) =>
                  void update({ scan: { ...settings.scan, schedule: next as SettingsModel["scan"]["schedule"] } })
                }
              />
            }
          />
        </div>
      </Card>

      <Card className="settings-section">
        <div className="card-header">
          <span className="card-title">
            <Icon name="cleanup" size={15} />
            Cleanup defaults
          </span>
          <span className="small muted">
            {settings.cleanup.selectedCategoryIds.length} categories selected for scans
          </span>
        </div>
        <div className="settings-card-body">
          <div style={{ padding: "12px 0" }}>
            <div className="label" style={{ marginBottom: 8 }}>
              Categories included in scans
            </div>
            <div className="category-list">
              {categories.map((category) => {
                const checked = settings.cleanup.selectedCategoryIds.includes(category.id);
                return (
                  <label key={category.id} className={`category-item ${checked ? "selected" : ""}`.trim()}>
                    <input
                      type="checkbox"
                      className="checkbox"
                      checked={checked}
                      onChange={() =>
                        void update({
                          cleanup: {
                            ...settings.cleanup,
                            selectedCategoryIds: checked
                              ? settings.cleanup.selectedCategoryIds.filter((id) => id !== category.id)
                              : [...settings.cleanup.selectedCategoryIds, category.id],
                          },
                        })
                      }
                    />
                    <span className="category-body">
                      <span className="category-name">
                        {category.label}
                        <span className={`risk risk-${category.risk}`}>
                          {category.risk === "low" ? "Low risk" : category.risk === "medium" ? "Medium risk" : "High risk"}
                        </span>
                      </span>
                      <span className="category-desc">{category.description}</span>
                    </span>
                  </label>
                );
              })}
            </div>
          </div>

          <Row
            title="Prefer system trash"
            description="When possible, removed items go to the operating system trash so you can restore them there."
            control={
              <Switch
                checked={settings.cleanup.preferTrash}
                label="Prefer system trash"
                onChange={(next) => void update({ cleanup: { ...settings.cleanup, preferTrash: next } })}
              />
            }
          />

          <div style={{ padding: "12px 0 16px" }}>
            <div className="label">Excluded paths</div>
            <p className="hint">
              Findings under these paths are never shown or removed. Use absolute paths. Wildcards:
              * matches inside a folder, ** matches across folders.
            </p>
            <div className="row" style={{ marginTop: 8 }}>
              <input
                className="input"
                style={{ maxWidth: 420 }}
                placeholder="/home/you/projects or C:/Users/you/Videos"
                value={excludedInput}
                onChange={(event) => {
                  setExcludedInput(event.target.value);
                  setExcludedError(null);
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    addExcludedPath();
                  }
                }}
                aria-label="New excluded path"
              />
              <Button icon="plus" onClick={addExcludedPath}>
                Add
              </Button>
            </div>
            {excludedError ? (
              <p className="small" style={{ color: "var(--danger)", marginTop: 6 }}>
                {excludedError}
              </p>
            ) : null}
            {settings.cleanup.excludedPaths.length > 0 ? (
              <div className="excluded-list">
                {settings.cleanup.excludedPaths.map((pattern) => (
                  <span key={pattern} className="excluded-chip">
                    <Icon name="folder" size={12} />
                    {pattern}
                    <button
                      type="button"
                      onClick={() => removeExcludedPath(pattern)}
                      aria-label={`Remove exclusion ${pattern}`}
                    >
                      <Icon name="close" size={12} />
                    </button>
                  </span>
                ))}
              </div>
            ) : (
              <p className="hint" style={{ marginTop: 8 }}>
                No exclusions yet.
              </p>
            )}
          </div>
        </div>
      </Card>

      <Card className="settings-section">
        <div className="card-header">
          <span className="card-title">
            <Icon name="updates" size={15} />
            Update behavior
          </span>
        </div>
        <div className="settings-card-body">
          <Row
            title="Download automatically"
            description="Downloads verified updates in the background after a check. Installation still requires confirmation."
            control={
              <Switch
                checked={settings.updates.autoDownload}
                label="Download automatically"
                onChange={(next) => void update({ updates: { ...settings.updates, autoDownload: next } })}
              />
            }
          />
          <Row
            title="Notify when updates are found"
            description="Shows a local notification after a check finds something new."
            control={
              <Switch
                checked={settings.updates.notifyWhenFound}
                label="Notify when updates are found"
                onChange={(next) => void update({ updates: { ...settings.updates, notifyWhenFound: next } })}
              />
            }
          />
          <Row
            title="Defer operating system updates"
            description="OS updates stay out of bulk actions so restarts never happen unexpectedly."
            control={
              <Switch
                checked={settings.updates.deferOsUpdates}
                label="Defer operating system updates"
                onChange={(next) => void update({ updates: { ...settings.updates, deferOsUpdates: next } })}
              />
            }
          />
        </div>
      </Card>

      <Card className="settings-section">
        <div className="card-header">
          <span className="card-title">
            <Icon name="info" size={15} />
            Notifications
          </span>
        </div>
        <div className="settings-card-body">
          <Row
            title="Enable notifications"
            description="Local notifications only. Nothing is sent anywhere."
            control={
              <Switch
                checked={settings.notifications.enabled}
                label="Enable notifications"
                onChange={(next) =>
                  void update({ notifications: { ...settings.notifications, enabled: next } })
                }
              />
            }
          />
          <Row
            title="Notify about updates"
            description="Alert when a check completes with new findings."
            control={
              <Switch
                checked={settings.notifications.onUpdates}
                label="Notify about updates"
                onChange={(next) =>
                  void update({ notifications: { ...settings.notifications, onUpdates: next } })
                }
              />
            }
          />
          <Row
            title="Notify about cleanup results"
            description="Alert when a cleanup finishes, including partial failures."
            control={
              <Switch
                checked={settings.notifications.onCleanup}
                label="Notify about cleanup results"
                onChange={(next) =>
                  void update({ notifications: { ...settings.notifications, onCleanup: next } })
                }
              />
            }
          />
        </div>
      </Card>

      <Card className="settings-section">
        <div className="card-header">
          <span className="card-title">
            <Icon name="globe" size={15} />
            Privacy and network
          </span>
          <Chip tone={net.state === "offline" ? "warning" : "success"} icon={net.state === "offline" ? "offline" : "online"}>
            {net.state === "offline" ? "Offline" : "Online"}
          </Chip>
        </div>
        <div className="settings-card-body">
          <Row
            title="Allow update checks"
            description="Required for update checks and downloads. Local scans and cleanup never need it."
            control={
              <Switch
                checked={settings.privacy.allowUpdateChecks}
                label="Allow update checks"
                onChange={(next) => void update({ privacy: { ...settings.privacy, allowUpdateChecks: next } })}
              />
            }
          />
          <Row
            title="Allow metadata lookups"
            description="Permits version and release metadata requests from the sources shown per item."
            control={
              <Switch
                checked={settings.privacy.allowMetadataLookup}
                label="Allow metadata lookups"
                onChange={(next) =>
                  void update({ privacy: { ...settings.privacy, allowMetadataLookup: next } })
                }
              />
            }
          />

          <div style={{ padding: "12px 0 16px" }}>
            <div className="label">Connections StableFrame can make</div>
            <div className="stack" style={{ gap: 6, marginTop: 8 }}>
              <div className="capability-note">
                <Icon name="chevron-right" size={13} style={{ marginTop: 3, flex: "none" }} />
                <span>
                  <strong>Update checks and downloads</strong>, only from the source listed next to
                  each item (for example Windows Package Manager, APT, Steam, or a vendor feed).
                </span>
              </div>
              <div className="capability-note">
                <Icon name="chevron-right" size={13} style={{ marginTop: 3, flex: "none" }} />
                <span>
                  <strong>Connectivity check</strong> to a standard reachability URL, only when you
                  start a network action or press Retry.
                </span>
              </div>
              <div className="capability-note">
                <Icon name="chevron-right" size={13} style={{ marginTop: 3, flex: "none" }} />
                <span>
                  <strong>Nothing else.</strong> No analytics, no crash reporting, no accounts, no
                  telemetry of any kind.
                </span>
              </div>
            </div>
          </div>

          {!isElectron() && hasNetOverride(getApi()) ? (
            <Row
              title="Simulate offline mode (preview)"
              description="Browser preview only: switch connectivity to test the offline experience."
              control={
                <Segmented
                  ariaLabel="Simulated connectivity"
                  value={netOverride ?? "online"}
                  options={[
                    { value: "online", label: "Online" },
                    { value: "offline", label: "Offline" },
                  ]}
                  onChange={(next) => setNetOverride(next as "online" | "offline")}
                />
              }
            />
          ) : null}
        </div>
      </Card>

      <Card className="settings-section">
        <div className="card-header">
          <span className="card-title">
            <Icon name="shield" size={15} />
            About StableFrame
          </span>
        </div>
        <div className="settings-card-body">
          <Row
            title={`StableFrame v${info?.appVersion ?? "0.1.0"}`}
            description="Free and open source software, licensed under GPL-3.0-or-later. Contributions and security reports are welcome on GitHub."
            control={
              <Button
                icon="external"
                onClick={() => void getApi().openExternal("https://github.com/CoderGnarw/stableframe")}
              >
                Repository
              </Button>
            }
          />
          <Row
            title="Platform capabilities"
            description={info?.capabilities.notes.join(" ") ?? "Loading capability notes."}
            control={<Chip tone="teal" icon="info">{info?.platformLabel ?? ""}</Chip>}
          />
          <Row
            title="Naming notice"
            description="The StableFrame name has had a preliminary web search only. Trademark and domain checks are still required before publishing."
            control={<Chip tone="warning" icon="alert">Pre-release</Chip>}
          />
          <InfoBanner>
            Full integration details, known limitations, and the connection list live in the
            project documentation.
          </InfoBanner>
        </div>
      </Card>
    </div>
  );
}
