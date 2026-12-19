// System Overview: a compact secondary dashboard. No device identifiers.

import { useEffect, useState } from "react";
import type { SystemOverview as Overview } from "../../shared/types";
import { formatBytes, formatRelative } from "../../shared/format";
import { getApi } from "../api/bridge";
import { Icon } from "../components/icons";
import { Button, Card, Chip, EmptyState, InfoBanner } from "../components/ui";
import { useStore } from "../store/store";

export function SystemOverviewView() {
  const info = useStore((state) => state.info);
  const setView = useStore((state) => state.setView);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    getApi()
      .getSystemOverview()
      .then((result) => {
        if (!cancelled) {
          setOverview(result);
          setError(null);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "Overview failed.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (loading) {
    return (
      <div className="empty-state">
        <span className="spinner spinner-lg" role="status" aria-label="Loading overview" />
        <div className="empty-title">Reading system information</div>
      </div>
    );
  }

  if (error || !overview) {
    return (
      <div className="stack">
        <div className="page-header">
          <h1>System Overview</h1>
        </div>
        <Card>
          <EmptyState
            icon="alert"
            title="Overview unavailable"
            description={error ?? "StableFrame could not read system information right now."}
          />
        </Card>
      </div>
    );
  }

  const usedRatio = (volume: { totalBytes: number; freeBytes: number }) =>
    volume.totalBytes > 0
      ? Math.max(2, Math.min(100, ((volume.totalBytes - volume.freeBytes) / volume.totalBytes) * 100))
      : 0;

  return (
    <div className="stack">
      <div className="page-header">
        <div>
          <h1>System Overview</h1>
          <p className="page-subtitle">
            A compact snapshot of this machine. Serial numbers and device identifiers are never
            collected.
          </p>
        </div>
        <div className="page-actions">
          {overview.demo ? <Chip tone="warning" icon="info">Demo data</Chip> : null}
          <Chip tone="neutral" icon="clock">
            {overview.lastScanAt ? `Last scan ${formatRelative(overview.lastScanAt)}` : "No scans yet"}
          </Chip>
        </div>
      </div>

      <div className="grid-4">
        <Card className="stat-card">
          <span className="stat-label">
            <Icon name="system" size={14} />
            Operating system
          </span>
          <span className="stat-value" style={{ fontSize: 17 }}>
            {overview.osName}
          </span>
          <span className="stat-hint truncate">{overview.osVersion}</span>
        </Card>
        <Card className="stat-card teal">
          <span className="stat-label">
            <Icon name="cpu" size={14} />
            Processor
          </span>
          <span className="stat-value" style={{ fontSize: 17 }}>
            {overview.hardware.cpu}
          </span>
          <span className="stat-hint">
            {overview.hardware.memoryTotalBytes > 0
              ? `${formatBytes(overview.hardware.memoryTotalBytes)} memory`
              : "Memory unknown"}
          </span>
        </Card>
        <Card className="stat-card">
          <span className="stat-label">
            <Icon name="spark" size={14} />
            Graphics
          </span>
          <span className="stat-value" style={{ fontSize: 15 }}>
            {overview.hardware.gpu[0] ?? "Unknown"}
          </span>
          <span className="stat-hint">
            {overview.hardware.gpu.length > 1
              ? `+${overview.hardware.gpu.length - 1} more adapter(s)`
              : "Single adapter"}
          </span>
        </Card>
        <Card className="stat-card teal">
          <span className="stat-label">
            <Icon name="drive" size={14} />
            Storage free
          </span>
          <span className="stat-value" style={{ fontSize: 17 }}>
            {overview.volumes.length > 0
              ? formatBytes(overview.volumes.reduce((sum, volume) => sum + volume.freeBytes, 0))
              : "Unknown"}
          </span>
          <span className="stat-hint">
            {overview.volumes.length} volume(s) reported
          </span>
        </Card>
      </div>

      <div className="grid-2">
        <Card>
          <div className="card-header">
            <span className="card-title">
              <Icon name="drive" size={15} />
              Storage
            </span>
          </div>
          <div className="card-body stack" style={{ gap: 16 }}>
            {overview.volumes.length === 0 ? (
              <p className="small muted">No volumes could be read with your current rights.</p>
            ) : (
              overview.volumes.map((volume) => (
                <div key={volume.id}>
                  <div className="row-between small" style={{ marginBottom: 6 }}>
                    <span className="row" style={{ gap: 8 }}>
                      <strong>{volume.label}</strong>
                      <Chip tone={volume.kind === "games" ? "accent" : "neutral"}>
                        {volume.kind}
                      </Chip>
                    </span>
                    <span className="muted">
                      {formatBytes(volume.freeBytes)} free of {formatBytes(volume.totalBytes)}
                    </span>
                  </div>
                  <div
                    className="meter"
                    role="img"
                    aria-label={`${volume.label}: ${formatBytes(volume.freeBytes)} free of ${formatBytes(volume.totalBytes)}`}
                  >
                    <div className="meter-used" style={{ width: `${usedRatio(volume)}%` }} />
                    <div className="meter-free" style={{ width: `${100 - usedRatio(volume)}%` }} />
                  </div>
                </div>
              ))
            )}
            <div className="row small muted">
              <span className="status-dot available" aria-hidden="true" />
              Used
              <span className="status-dot installed" aria-hidden="true" style={{ background: "var(--teal)" }} />
              Free
            </div>
          </div>
        </Card>

        <Card>
          <div className="card-header">
            <span className="card-title">
              <Icon name="activity" size={15} />
              Pending maintenance
            </span>
          </div>
          <div className="card-body stack" style={{ gap: 10 }}>
            {overview.pendingMaintenance.length === 0 ? (
              <p className="small muted">Nothing pending. Run a scan to refresh this list.</p>
            ) : (
              overview.pendingMaintenance.map((entry) => (
                <div key={entry.label} className="row-between">
                  <span className="row" style={{ gap: 9 }}>
                    <span
                      className={`status-dot ${entry.severity === "warning" ? "failed" : "available"}`}
                      aria-hidden="true"
                    />
                    {entry.label}
                  </span>
                  <Chip tone={entry.severity === "warning" ? "warning" : "accent"}>
                    {entry.count}
                  </Chip>
                </div>
              ))
            )}
            <hr className="divider" />
            <div className="row-between">
              <span className="small muted">Uptime</span>
              <span className="small">
                {overview.uptimeSeconds
                  ? `${Math.floor(overview.uptimeSeconds / 3600)} h ${Math.floor((overview.uptimeSeconds % 3600) / 60)} min`
                  : "Unknown"}
              </span>
            </div>
            <div className="row-between">
              <span className="small muted">Kernel</span>
              <span className="small mono">{overview.kernel ?? "n/a"}</span>
            </div>
            <div className="row" style={{ marginTop: 4 }}>
              <Button onClick={() => setView("updates")} size="sm" variant="primary" icon="updates">
                Open updates
              </Button>
              <Button onClick={() => setView("cleanup")} size="sm" icon="cleanup">
                Open cleanup
              </Button>
            </div>
          </div>
        </Card>
      </div>

      <Card>
        <div className="card-header">
          <span className="card-title">
            <Icon name="shield" size={15} />
            What StableFrame can read on this platform
          </span>
          <Chip tone="teal" icon="info">
            {info?.platformLabel ?? "This device"}
          </Chip>
        </div>
        <div className="card-body stack" style={{ gap: 8 }}>
          {info?.capabilities.notes.map((note) => (
            <div key={note} className="capability-note">
              <Icon name="chevron-right" size={13} style={{ marginTop: 3, flex: "none" }} />
              <span>{note}</span>
            </div>
          ))}
          <InfoBanner>
            Unsupported features are listed as unavailable instead of simulated. Rescan any time to
            refresh this overview.
          </InfoBanner>
        </div>
      </Card>
    </div>
  );
}
