// Updates: separate categories for games, apps, OS, and drivers with
// filters, search, per-item actions, install confirmation, and a safe bulk
// action for verified items.

import { useMemo, useState } from "react";
import type { InstallConsent, UpdateCategory, UpdateItem } from "../../shared/types";
import { formatBytes, formatDateTime } from "../../shared/format";
import { isBulkActionSafe, requiredPrivilege } from "../../shared/updates/compat";
import { getApi } from "../api/bridge";
import { Icon } from "../components/icons";
import {
  Button,
  Card,
  Chip,
  DemoBadge,
  EmptyState,
  ErrorBanner,
  Modal,
  ProgressBar,
  StatusChip,
  WarningBanner,
} from "../components/ui";
import { useStore } from "../store/store";

type TabId = UpdateCategory;
type StatusFilter = "all" | "actionable" | "installed" | "blocked";

const TABS: { id: TabId; label: string }[] = [
  { id: "game", label: "Games" },
  { id: "app", label: "Apps" },
  { id: "os", label: "Operating system" },
  { id: "driver", label: "Drivers" },
];

const STATUS_FILTERS: { id: StatusFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "actionable", label: "Actionable" },
  { id: "installed", label: "Installed" },
  { id: "blocked", label: "Blocked" },
];

/** Launcher handoff URL for game updates, when the source exposes one. */
function externalUrl(item: UpdateItem): string | null {
  if (item.category === "game" && item.sourceRef) return `steam://run/${item.sourceRef}`;
  return null;
}

function makeConsent(item: UpdateItem, platform: "windows" | "macos" | "linux" | "unknown"): InstallConsent {
  return {
    updateId: item.id,
    confirmedAt: new Date().toISOString(),
    shownVersion: item.availableVersion,
    sourceLabel: item.source.label,
    acceptedPrivilege: requiredPrivilege(item.category, platform),
  };
}

export function Updates() {
  const updates = useStore((state) => state.updates);
  const updateCheck = useStore((state) => state.updateCheck);
  const updateFailures = useStore((state) => state.updateFailures);
  const updateCheckedAt = useStore((state) => state.updateCheckedAt);
  const itemOps = useStore((state) => state.itemOps);
  const checkUpdates = useStore((state) => state.checkUpdates);
  const downloadUpdate = useStore((state) => state.downloadUpdate);
  const installUpdate = useStore((state) => state.installUpdate);
  const info = useStore((state) => state.info);
  const net = useStore((state) => state.net);
  const pushToast = useStore((state) => state.pushToast);

  const [tab, setTab] = useState<TabId>("game");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [query, setQuery] = useState("");
  const [installTarget, setInstallTarget] = useState<UpdateItem | null>(null);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [installing, setInstalling] = useState(false);

  const offline = net.state === "offline";

  const counts = useMemo(() => {
    const map: Record<TabId, number> = { game: 0, app: 0, os: 0, driver: 0 };
    for (const item of updates) {
      if (item.status === "available" || item.status === "downloaded" || item.status === "failed") {
        map[item.category] += 1;
      }
    }
    return map;
  }, [updates]);

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return updates
      .filter((item) => item.category === tab)
      .filter((item) => {
        if (statusFilter === "actionable") {
          return item.status === "available" || item.status === "downloaded" || item.status === "failed";
        }
        if (statusFilter === "installed") return item.status === "installed";
        if (statusFilter === "blocked") return item.status === "blocked";
        return true;
      })
      .filter((item) => {
        if (!needle) return true;
        return (
          item.name.toLowerCase().includes(needle) ||
          item.publisher.toLowerCase().includes(needle) ||
          item.source.label.toLowerCase().includes(needle)
        );
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [updates, tab, statusFilter, query]);

  const bulkTargets = updates.filter(isBulkActionSafe);

  const runBulkInstall = async () => {
    setInstalling(true);
    let succeeded = 0;
    const failures: string[] = [];
    for (const item of bulkTargets) {
      const consent = makeConsent(item, info?.platform ?? "unknown");
      await installUpdate(item.id, consent);
      const after = useStore.getState().updates.find((entry) => entry.id === item.id);
      if (after?.status === "installed") succeeded += 1;
      else failures.push(item.name);
    }
    setInstalling(false);
    setBulkOpen(false);
    pushToast({
      kind: failures.length > 0 ? "warning" : "success",
      title: `Bulk update finished: ${succeeded} installed`,
      detail: failures.length > 0 ? `Failed: ${failures.join(", ")}` : "All selected updates confirmed by their sources.",
    });
  };

  return (
    <div className="stack">
      <div className="page-header">
        <div>
          <h1>Updates</h1>
          <p className="page-subtitle">
            Games, apps, operating system, and drivers stay separate so you can judge each source
            on its own. Nothing installs without confirmation.
          </p>
        </div>
        <div className="page-actions">
          {info?.demo ? <DemoBadge /> : null}
          <Button
            variant="primary"
            icon="scan"
            loading={updateCheck.running}
            disabled={offline}
            onClick={() => void checkUpdates()}
          >
            {updateCheck.running ? "Checking" : "Check again"}
          </Button>
          <Button
            variant="teal"
            icon="install"
            disabled={bulkTargets.length === 0 || offline || updateCheck.running}
            title={
              bulkTargets.length === 0
                ? "No verified, installable updates right now"
                : "Install all verified updates that support it (OS updates excluded)"
            }
            onClick={() => setBulkOpen(true)}
          >
            Update all safe items ({bulkTargets.length})
          </Button>
        </div>
      </div>

      {offline ? (
        <WarningBanner>
          Offline: checks and downloads are paused. Cached results below stay visible, and
          StableFrame will not invent driver or update availability without a connection.
        </WarningBanner>
      ) : null}

      {updateCheck.running ? (
        <Card pad>
          <ProgressBar
            percent={updateCheck.percent}
            label={updateCheck.message ?? "Checking sources"}
            indeterminate={updateCheck.percent === 0}
          />
          <p className="small muted" style={{ marginTop: 8 }}>
            Each source is checked with a timeout. Slow sources fail individually without blocking
            the rest.
          </p>
        </Card>
      ) : null}

      {updateCheck.error ? <ErrorBanner>{updateCheck.error}</ErrorBanner> : null}

      {updateFailures.length > 0 && !updateCheck.running ? (
        <WarningBanner>
          <strong>{updateFailures.length} source(s) did not respond.</strong>
          <div className="small" style={{ marginTop: 4 }}>
            {updateFailures.map((failure) => (
              <div key={failure.source}>
                {failure.source}: {failure.reason}
              </div>
            ))}
          </div>
        </WarningBanner>
      ) : null}

      <div className="tabs" role="tablist" aria-label="Update categories">
        {TABS.map((entry) => (
          <button
            key={entry.id}
            type="button"
            role="tab"
            aria-selected={tab === entry.id}
            className={`tab ${tab === entry.id ? "active" : ""}`.trim()}
            onClick={() => setTab(entry.id)}
          >
            {entry.label}
            {counts[entry.id] > 0 ? <span className="tab-count">{counts[entry.id]}</span> : null}
          </button>
        ))}
      </div>

      <div className="filters-row">
        <label className="row" style={{ gap: 8 }}>
          <span className="sr-only">Search updates</span>
          <span className="search-input" style={{ position: "relative" }}>
            <Icon
              name="search"
              size={14}
              style={{ position: "absolute", left: 10, top: 10, color: "var(--text-dim)" }}
            />
            <input
              className="input"
              style={{ paddingLeft: 30 }}
              placeholder="Search name, publisher, source"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </span>
        </label>
        <div className="segmented" role="group" aria-label="Filter by status">
          {STATUS_FILTERS.map((entry) => (
            <button
              key={entry.id}
              type="button"
              className={statusFilter === entry.id ? "active" : ""}
              aria-pressed={statusFilter === entry.id}
              onClick={() => setStatusFilter(entry.id)}
            >
              {entry.label}
            </button>
          ))}
        </div>
        {updateCheckedAt ? (
          <span className="small muted">Checked {formatDateTime(updateCheckedAt)}</span>
        ) : (
          <span className="small muted">Not checked yet in this session</span>
        )}
      </div>

      <Card>
        {visible.length === 0 ? (
          <EmptyState
            icon={updates.length === 0 ? "updates" : "filter"}
            title={updates.length === 0 ? "No update check yet" : "Nothing matches these filters"}
            description={
              updates.length === 0
                ? tab === "driver"
                  ? "Driver availability depends on your operating system and device. StableFrame only lists drivers from trusted, documented sources when they exist."
                  : "Run a check to query the official sources for this category."
                : "Adjust the search or status filter to see more items."
            }
            action={
              updates.length === 0 ? (
                <Button
                  variant="primary"
                  icon="scan"
                  disabled={offline}
                  loading={updateCheck.running}
                  onClick={() => void checkUpdates([tab])}
                >
                  Check {TABS.find((entry) => entry.id === tab)?.label.toLowerCase()}
                </Button>
              ) : undefined
            }
          />
        ) : (
          <div className="list-rows">
            {visible.map((item) => (
              <UpdateRow
                key={item.id}
                item={item}
                op={itemOps[item.id]}
                onDownload={() => void downloadUpdate(item.id)}
                onInstall={() => setInstallTarget(item)}
                offline={offline}
              />
            ))}
          </div>
        )}
      </Card>

      {tab === "driver" && updates.length > 0 ? (
        <Card pad>
          <div className="capability-note">
            <Icon name="info" size={14} style={{ marginTop: 2, flex: "none" }} />
            <span>
              Driver availability and install support vary by operating system and device.
              StableFrame never recommends a driver only because its version number is higher:
              unsigned or unverifiable packages stay blocked, and compatibility notes are shown
              before you decide.
            </span>
          </div>
        </Card>
      ) : null}

      {installTarget ? (
        <InstallDialog
          item={installTarget}
          platform={info?.platform ?? "unknown"}
          busy={installing}
          onClose={() => setInstallTarget(null)}
          onConfirm={async () => {
            setInstalling(true);
            try {
              if (installTarget.installSupport === "open-external") {
                const url = externalUrl(installTarget);
                const result = url ? await getApi().openExternal(url) : { opened: false };
                pushToast({
                  kind: "info",
                  title: result.opened
                    ? `Opened ${installTarget.source.label}`
                    : `${installTarget.source.label} handles this update`,
                  detail: url
                    ? "StableFrame handed the update to the launcher. It does not modify game files directly."
                    : "Open the source application to apply this update. StableFrame will detect it on the next check.",
                });
                setInstallTarget(null);
                return;
              }
              await installUpdate(installTarget.id, makeConsent(installTarget, info?.platform ?? "unknown"));
              setInstallTarget(null);
            } finally {
              setInstalling(false);
            }
          }}
        />
      ) : null}

      {bulkOpen ? (
        <Modal
          title="Update all safe items"
          subtitle="Verified updates that support installation, excluding operating system updates."
          onClose={() => setBulkOpen(false)}
          footer={
            <>
              <Button variant="ghost" onClick={() => setBulkOpen(false)} disabled={installing}>
                Cancel
              </Button>
              <Button variant="primary" loading={installing} onClick={() => void runBulkInstall()} icon="install">
                Install {bulkTargets.length} update(s)
              </Button>
            </>
          }
        >
          <p className="small muted">
            Each item is confirmed against its source, version, and privilege requirements before
            installation. Items that fail are reported individually.
          </p>
          <div className="list-rows" style={{ border: "1px solid var(--border)", borderRadius: 10 }}>
            {bulkTargets.map((item) => (
              <div key={item.id} className="update-row" style={{ padding: "10px 14px" }}>
                <div className="update-main">
                  <span className="update-title">{item.name}</span>
                  <span className="update-meta">
                    <span>{item.source.label}</span>
                    <span className="version-pill current">{item.installedVersion ?? "unknown"}</span>
                    <span className="version-arrow" aria-hidden="true">
                      →
                    </span>
                    <span className="version-pill next">{item.availableVersion}</span>
                  </span>
                </div>
                <Chip tone={item.privilege === "admin" ? "warning" : "neutral"} icon={item.privilege === "admin" ? "lock" : "check"}>
                  {item.privilege === "admin" ? "Approval needed" : "User level"}
                </Chip>
              </div>
            ))}
          </div>
        </Modal>
      ) : null}
    </div>
  );
}

function UpdateRow({
  item,
  op,
  onDownload,
  onInstall,
  offline,
}: {
  item: UpdateItem;
  op?: { running: boolean; percent: number; phase: string; message?: string; error?: string };
  onDownload: () => void;
  onInstall: () => void;
  offline: boolean;
}) {
  const canDownload =
    (item.installSupport === "one-click" || item.installSupport === "download-only") &&
    (item.status === "available" || item.status === "failed");
  const canInstall =
    (item.installSupport === "one-click" || item.installSupport === "download-only") &&
    (item.status === "available" || item.status === "downloaded" || item.status === "failed");
  const isGame = item.category === "game" && item.installSupport === "open-external";

  return (
    <div className="update-row">
      <span className="game-icon" aria-hidden="true">
        <Icon
          name={
            item.category === "driver"
              ? "cpu"
              : item.category === "os"
                ? "system"
                : item.category === "game"
                  ? "hub"
                  : "folder"
          }
          size={16}
        />
      </span>

      <div className="update-main">
        <span className="row" style={{ gap: 8 }}>
          <span className="update-title">{item.name}</span>
          <StatusChip status={item.status} />
          {!item.verified ? (
            <Chip tone="danger" icon="lock">
              Unverified
            </Chip>
          ) : null}
        </span>

        <span className="update-meta">
          <span>{item.publisher}</span>
          {item.installedVersion ? (
            <>
              <span className="version-pill current">{item.installedVersion}</span>
              <span className="version-arrow" aria-hidden="true">
                →
              </span>
            </>
          ) : null}
          <span className="version-pill next">{item.availableVersion}</span>
          <span aria-hidden="true">·</span>
          <Chip tone="neutral" icon="shield" title={item.source.detail ?? "Trusted source"}>
            {item.source.label}
          </Chip>
          {item.releaseDate ? (
            <>
              <span aria-hidden="true">·</span>
              <span>{formatDateTime(item.releaseDate)}</span>
            </>
          ) : null}
          {item.sizeBytes ? (
            <>
              <span aria-hidden="true">·</span>
              <span>{formatBytes(item.sizeBytes)}</span>
            </>
          ) : null}
          {item.category === "driver" && item.deviceCategory ? (
            <>
              <span aria-hidden="true">·</span>
              <span>{item.deviceCategory}</span>
            </>
          ) : null}
        </span>

        {item.compatibility ? (
          <span className="small muted">Compatibility: {item.compatibility}</span>
        ) : null}
        {item.limitation ? <span className="small muted">Limitation: {item.limitation}</span> : null}
        {item.blockedReason ? (
          <span className="small" style={{ color: "var(--danger)" }}>
            Blocked: {item.blockedReason}
          </span>
        ) : null}
        {item.status === "failed" && item.error ? (
          <span className="small" style={{ color: "var(--danger)" }}>
            Last attempt failed: {item.error}
          </span>
        ) : null}
        {op?.running ? (
          <span style={{ marginTop: 6, display: "block" }}>
            <ProgressBar percent={op.percent} label={op.message ?? op.phase} teal />
          </span>
        ) : null}
      </div>

      <div className="update-actions">
        {item.status === "blocked" ? (
          <Chip tone="danger" icon="lock">
            No action
          </Chip>
        ) : isGame ? (
          <Button
            size="sm"
            icon="external"
            onClick={onInstall}
            title="StableFrame opens the launcher to apply this update"
          >
            Open launcher
          </Button>
        ) : item.installSupport === "open-external" ? (
          <Button size="sm" icon="external" onClick={onInstall}>
            Open source
          </Button>
        ) : item.installSupport === "none" ? (
          <Chip tone="neutral" icon="info">
            Display only
          </Chip>
        ) : (
          <>
            {canDownload ? (
              <Button
                size="sm"
                icon="download"
                disabled={offline || op?.running}
                onClick={onDownload}
                title={offline ? "Downloads need a connection" : "Download only"}
              >
                Download
              </Button>
            ) : null}
            {canInstall ? (
              <Button
                size="sm"
                variant={item.status === "downloaded" ? "primary" : "default"}
                icon="install"
                disabled={offline || op?.running}
                onClick={onInstall}
                title={offline ? "Installation needs a connection" : "Review and install"}
              >
                {op?.running ? "Working" : "Install"}
              </Button>
            ) : null}
            {item.status === "installed" ? (
              <Chip tone="success" icon="check">
                Done
              </Chip>
            ) : null}
          </>
        )}
      </div>
    </div>
  );
}

function InstallDialog({
  item,
  platform,
  busy,
  onClose,
  onConfirm,
}: {
  item: UpdateItem;
  platform: "windows" | "macos" | "linux" | "unknown";
  busy: boolean;
  onClose: () => void;
  onConfirm: () => Promise<void>;
}) {
  const privilege = requiredPrivilege(item.category, platform);
  const isExternal = item.installSupport === "open-external";

  return (
    <Modal
      title={isExternal ? `Open ${item.source.label}` : `Install ${item.name}`}
      subtitle={
        isExternal
          ? "This update is applied by its source application."
          : "Review the details before StableFrame proceeds."
      }
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button
            variant="primary"
            icon={isExternal ? "external" : "install"}
            loading={busy}
            onClick={() => void onConfirm()}
          >
            {isExternal ? `Open ${item.source.label}` : "Install"}
          </Button>
        </>
      }
    >
      <dl className="kv">
        <dt>Source</dt>
        <dd>
          {item.source.label} {item.source.trusted ? "(trusted)" : "(untrusted)"}
          {item.source.detail ? <div className="small dim">{item.source.detail}</div> : null}
        </dd>
        <dt>Version</dt>
        <dd className="mono">
          {item.installedVersion ?? "not installed"} → {item.availableVersion}
        </dd>
        {item.sizeBytes ? (
          <>
            <dt>Download size</dt>
            <dd>{formatBytes(item.sizeBytes)}</dd>
          </>
        ) : null}
        {item.releaseDate ? (
          <>
            <dt>Released</dt>
            <dd>{formatDateTime(item.releaseDate)}</dd>
          </>
        ) : null}
        <dt>Expected impact</dt>
        <dd>
          {item.notes ?? "Standard update. "}
          {item.limitation ? ` ${item.limitation}` : ""}
          {item.compatibility ? ` ${item.compatibility}` : ""}
        </dd>
        <dt>Privileges</dt>
        <dd>
          {privilege === "admin"
            ? "Administrator approval will be requested at install time, with the reason shown."
            : "Runs with your current user rights."}
        </dd>
        <dt>Rollback</dt>
        <dd>{item.rollback ?? "No rollback path is documented by this source."}</dd>
        <dt>Verification</dt>
        <dd>
          {item.verified
            ? "Package signature and source verified."
            : "This package cannot be verified and cannot be installed."}
        </dd>
      </dl>

      {!item.verified ? (
        <ErrorBanner>This package cannot be verified, so installation stays disabled.</ErrorBanner>
      ) : null}

      <p className="small muted">
        StableFrame will not mark this update complete until {item.source.label} confirms success.
      </p>
    </Modal>
  );
}
