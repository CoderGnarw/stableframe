// Activity: a readable log of scans, downloads, installs, cleanup, failures,
// and restores. No file contents are ever recorded.

import { useEffect, useMemo, useState } from "react";
import type { ActivityKind } from "../../shared/types";
import { formatRelative } from "../../shared/format";
import { Icon, type IconName } from "../components/icons";
import { Button, Card, Chip, EmptyState } from "../components/ui";
import { useStore } from "../store/store";

type Filter = "all" | "scan" | "download" | "install" | "cleanup" | "error" | "undo";

const FILTERS: { id: Filter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "scan", label: "Scans" },
  { id: "download", label: "Downloads" },
  { id: "install", label: "Installs" },
  { id: "cleanup", label: "Cleanup" },
  { id: "error", label: "Failures" },
  { id: "undo", label: "Restores" },
];

function iconFor(kind: ActivityKind, level: string): IconName {
  if (level === "error") return "alert";
  if (kind === "download") return "download";
  if (kind === "install") return "install";
  if (kind === "cleanup") return "trash";
  if (kind === "undo") return "restore";
  if (kind === "scan") return "scan";
  if (kind === "offline") return "offline";
  return "info";
}

export function Activity() {
  const activity = useStore((state) => state.activity);
  const loadActivity = useStore((state) => state.loadActivity);
  const clearActivity = useStore((state) => state.clearActivity);
  const lastBatch = useStore((state) => state.lastBatch);
  const restoreLastBatch = useStore((state) => state.restoreLastBatch);

  const [filter, setFilter] = useState<Filter>("all");

  useEffect(() => {
    void loadActivity();
  }, [loadActivity]);

  const visible = useMemo(() => {
    if (filter === "all") return activity;
    if (filter === "error") {
      return activity.filter((entry) => entry.level === "error" || entry.level === "warning");
    }
    return activity.filter((entry) => entry.kind === filter);
  }, [activity, filter]);

  return (
    <div className="stack">
      <div className="page-header">
        <div>
          <h1>Activity</h1>
          <p className="page-subtitle">
            Everything StableFrame has done in this profile. Entries store action summaries only,
            never file contents or identifiers.
          </p>
        </div>
        <div className="page-actions">
          <Button variant="ghost" icon="restore" onClick={() => void loadActivity()}>
            Refresh
          </Button>
          <Button
            variant="ghost"
            icon="trash"
            disabled={activity.length === 0}
            onClick={() => void clearActivity()}
          >
            Clear log
          </Button>
        </div>
      </div>

      {lastBatch?.restoreSupported ? (
        <Card pad>
          <div className="row-between">
            <div className="row" style={{ gap: 12 }}>
              <span className="activity-icon success">
                <Icon name="restore" size={15} />
              </span>
              <div>
                <div className="activity-title">Cleanup batch {lastBatch.batchId} can be restored</div>
                <div className="activity-detail">
                  {lastBatch.quarantinedCount} item(s) are held in quarantine.
                </div>
              </div>
            </div>
            <Button variant="teal" icon="restore" onClick={() => void restoreLastBatch()}>
              Restore batch
            </Button>
          </div>
        </Card>
      ) : null}

      <div className="filters-row">
        <div className="segmented" role="group" aria-label="Filter activity">
          {FILTERS.map((entry) => (
            <button
              key={entry.id}
              type="button"
              className={filter === entry.id ? "active" : ""}
              aria-pressed={filter === entry.id}
              onClick={() => setFilter(entry.id)}
            >
              {entry.label}
            </button>
          ))}
        </div>
        <span className="small muted">{visible.length} entr{visible.length === 1 ? "y" : "ies"}</span>
      </div>

      <Card>
        {visible.length === 0 ? (
          <EmptyState
            icon="activity"
            title="No activity yet"
            description="Scans, downloads, installs, and cleanups will appear here as you use StableFrame."
          />
        ) : (
          <div className="list-rows">
            {visible.map((entry) => (
              <div key={entry.id} className="activity-item">
                <span className={`activity-icon ${entry.level}`}>
                  <Icon name={iconFor(entry.kind, entry.level)} size={14} />
                </span>
                <div className="activity-body">
                  <div className="activity-title">{entry.title}</div>
                  {entry.detail ? <div className="activity-detail">{entry.detail}</div> : null}
                </div>
                <Chip tone="neutral">{entry.kind}</Chip>
                <span className="activity-time">{formatRelative(entry.at)}</span>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
