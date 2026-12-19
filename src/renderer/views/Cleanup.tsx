// Cleanup: category selection, dry-run scan, review of findings, then one
// clearly labeled apply action with safeguards for permanent deletion.

import { useEffect, useMemo, useState } from "react";
import type { CleanupFinding } from "../../shared/types";
import { formatBytes } from "../../shared/format";
import { Icon } from "../components/icons";
import {
  Button,
  Card,
  Chip,
  DemoBadge,
  EmptyState,
  ErrorBanner,
  InfoBanner,
  Modal,
  ProgressBar,
  RiskBadge,
  WarningBanner,
} from "../components/ui";
import { useStore } from "../store/store";

function groupFindings(findings: CleanupFinding[]): Map<string, CleanupFinding[]> {
  const map = new Map<string, CleanupFinding[]>();
  for (const finding of findings) {
    const list = map.get(finding.categoryId) ?? [];
    list.push(finding);
    map.set(finding.categoryId, list);
  }
  return map;
}

export function Cleanup() {
  const categories = useStore((state) => state.cleanupCategories);
  const selection = useStore((state) => state.cleanupSelection);
  const setSelection = useStore((state) => state.setCleanupSelection);
  const scan = useStore((state) => state.cleanupScan);
  const scanOp = useStore((state) => state.cleanupScanOp);
  const applyOp = useStore((state) => state.cleanupApplyOp);
  const runScan = useStore((state) => state.runCleanupScan);
  const toggleFinding = useStore((state) => state.toggleFinding);
  const setFindingsSelected = useStore((state) => state.setFindingsSelected);
  const applyCleanup = useStore((state) => state.applyCleanup);
  const restoreLastBatch = useStore((state) => state.restoreLastBatch);
  const lastBatch = useStore((state) => state.lastBatch);
  const loadCategories = useStore((state) => state.loadCleanupCategories);
  const settings = useStore((state) => state.settings);

  const [confirmPermanent, setConfirmPermanent] = useState(false);
  const [acknowledged, setAcknowledged] = useState(false);

  useEffect(() => {
    if (categories.length === 0) void loadCategories();
  }, [categories.length, loadCategories]);

  const selectedFindings = useMemo(
    () => (scan ? scan.findings.filter((finding) => finding.selected) : []),
    [scan],
  );
  const selectedBytes = selectedFindings.reduce((sum, finding) => sum + finding.sizeBytes, 0);
  const selectedPermanent = selectedFindings.filter((finding) => finding.permanent);
  const grouped = useMemo(
    () => (scan ? groupFindings(scan.findings) : new Map<string, CleanupFinding[]>()),
    [scan],
  );
  const excludedCount = scan?.excludedPaths.length ?? 0;

  const startApply = () => {
    if (selectedPermanent.length > 0) {
      setAcknowledged(false);
      setConfirmPermanent(true);
      return;
    }
    void applyCleanup(false);
  };

  return (
    <div className="stack">
      <div className="page-header">
        <div>
          <h1>Cleanup</h1>
          <p className="page-subtitle">
            A dry run first: pick categories, scan, review every finding, then apply exactly what
            you selected. Nothing is deleted automatically.
          </p>
        </div>
        <div className="page-actions">
          <DemoBadge />
          <Chip tone="teal" icon="shield">
            Local only, works offline
          </Chip>
        </div>
      </div>

      <InfoBanner>
        Cleanup candidates must match well known locations and pass safety checks. Documents, save
        games, and application files are never classified as junk.
      </InfoBanner>

      <div className="grid-2" style={{ alignItems: "start" }}>
        <Card>
          <div className="card-header">
            <span className="card-title">
              <Icon name="filter" size={15} />
              Categories to scan
            </span>
            <span className="small muted">{selection.length} selected</span>
          </div>
          <div className="card-body">
            {categories.length === 0 ? (
              <div className="row muted small">
                <span className="spinner" aria-hidden="true" /> Loading categories
              </div>
            ) : (
              <div className="category-list">
                {categories.map((category) => {
                  const checked = selection.includes(category.id);
                  return (
                    <label
                      key={category.id}
                      className={`category-item ${checked ? "selected" : ""}`.trim()}
                    >
                      <input
                        type="checkbox"
                        className="checkbox"
                        checked={checked}
                        onChange={() =>
                          setSelection(
                            checked
                              ? selection.filter((id) => id !== category.id)
                              : [...selection, category.id],
                          )
                        }
                      />
                      <span className="category-body">
                        <span className="category-name">
                          {category.label}
                          <RiskBadge risk={category.risk} />
                          {category.mode === "permanent" ? (
                            <Chip tone="danger" icon="alert">
                              Permanent
                            </Chip>
                          ) : category.mode === "trash" ? (
                            <Chip tone="neutral" icon="trash">
                              To trash
                            </Chip>
                          ) : (
                            <Chip tone="neutral" icon="restore">
                              Restorable
                            </Chip>
                          )}
                        </span>
                        <span className="category-desc">{category.description}</span>
                        {category.caution ? (
                          <span className="category-caution">{category.caution}</span>
                        ) : null}
                      </span>
                    </label>
                  );
                })}
              </div>
            )}

            {settings && settings.cleanup.excludedPaths.length > 0 ? (
              <p className="small muted" style={{ marginTop: 12 }}>
                {settings.cleanup.excludedPaths.length} excluded path(s) from Settings are applied
                to every scan.
              </p>
            ) : null}

            <div className="row" style={{ marginTop: 16 }}>
              <Button
                variant="primary"
                icon="scan"
                loading={scanOp.running}
                disabled={selection.length === 0}
                onClick={() => void runScan()}
              >
                {scanOp.running ? "Scanning" : scan ? "Rescan" : "Run cleanup scan"}
              </Button>
              {selection.length === 0 ? (
                <span className="small muted">Select at least one category.</span>
              ) : null}
            </div>
          </div>
        </Card>

        <Card>
          <div className="card-header">
            <span className="card-title">
              <Icon name="info" size={15} />
              How this stays safe
            </span>
          </div>
          <div className="card-body stack" style={{ gap: 10 }}>
            <div className="capability-note">
              <Icon name="check" size={14} style={{ marginTop: 3, flex: "none" }} />
              <span>Scans are read only. Deletion happens only after you review the findings.</span>
            </div>
            <div className="capability-note">
              <Icon name="check" size={14} style={{ marginTop: 3, flex: "none" }} />
              <span>Items move to the system trash or a restorable quarantine where possible.</span>
            </div>
            <div className="capability-note">
              <Icon name="check" size={14} style={{ marginTop: 3, flex: "none" }} />
              <span>Permanent categories start unselected and need an extra confirmation.</span>
            </div>
            <div className="capability-note">
              <Icon name="check" size={14} style={{ marginTop: 3, flex: "none" }} />
              <span>Excluded paths and symlinks are skipped automatically as a safety net.</span>
            </div>
            {excludedCount > 0 ? (
              <Chip tone="neutral" icon="folder">
                {excludedCount} finding(s) matched exclusions and were kept
              </Chip>
            ) : null}
          </div>
        </Card>
      </div>

      {scanOp.running ? (
        <Card pad>
          <ProgressBar
            percent={scanOp.percent}
            label={scanOp.message ?? "Scanning"}
            indeterminate={scanOp.percent === 0}
          />
        </Card>
      ) : null}

      {scanOp.error ? <ErrorBanner>{scanOp.error}</ErrorBanner> : null}

      {scan ? (
        <Card>
          <div className="card-header">
            <span className="card-title">
              <Icon name="cleanup" size={15} />
              Scan results
            </span>
            <div className="row">
              <Chip tone="accent" icon="folder">
                {scan.findings.length} candidate(s)
              </Chip>
              <Chip tone="teal" icon="drive">
                {formatBytes(scan.totalBytes)} recoverable
              </Chip>
              {scan.demo ? <DemoBadge /> : null}
            </div>
          </div>

          <div className="card-body stack" style={{ gap: 10 }}>
            {scan.limitations.map((limitation) => (
              <div key={limitation} className="capability-note">
                <Icon name="info" size={14} style={{ marginTop: 3, flex: "none" }} />
                <span>{limitation}</span>
              </div>
            ))}
          </div>

          {scan.findings.length === 0 ? (
            <EmptyState
              icon="check"
              title="Nothing to clean up"
              description="The selected categories produced no high confidence candidates. That is a good result."
              action={
                <Button variant="default" icon="scan" onClick={() => void runScan()}>
                  Scan again
                </Button>
              }
            />
          ) : (
            <>
              <div className="card-body" style={{ paddingTop: 0, paddingBottom: 8 }}>
                <div className="row-between">
                  <span className="small muted">
                    Select the findings you want removed. All items in low risk categories start
                    selected.
                  </span>
                  <div className="row">
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setFindingsSelected(scan.findings.map((f) => f.id), true)}
                    >
                      Select all
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setFindingsSelected(scan.findings.map((f) => f.id), false)}
                    >
                      Clear
                    </Button>
                  </div>
                </div>
              </div>

              <div className="list-rows">
                {[...grouped.entries()].map(([categoryId, findings]) => {
                  const category = categories.find((entry) => entry.id === categoryId);
                  const allSelected = findings.every((finding) => finding.selected);
                  return (
                    <div key={categoryId}>
                      <div
                        className="row-between"
                        style={{
                          padding: "10px 18px",
                          background: "var(--surface-2)",
                          borderTop: "1px solid var(--border)",
                        }}
                      >
                        <span className="row" style={{ gap: 10 }}>
                          <input
                            type="checkbox"
                            className="checkbox"
                            checked={allSelected}
                            aria-label={`Select all ${category?.label ?? categoryId} findings`}
                            onChange={(event) =>
                              setFindingsSelected(
                                findings.map((finding) => finding.id),
                                event.target.checked,
                              )
                            }
                          />
                          <strong className="small">{category?.label ?? categoryId}</strong>
                          <RiskBadge risk={category?.risk ?? "low"} />
                          <span className="small muted">
                            {findings.length} item(s) ·{" "}
                            {formatBytes(findings.reduce((sum, f) => sum + f.sizeBytes, 0))}
                          </span>
                        </span>
                      </div>
                      {findings.map((finding) => (
                        <label key={finding.id} className="finding-row" style={{ cursor: "pointer" }}>
                          <input
                            type="checkbox"
                            className="checkbox"
                            checked={finding.selected}
                            onChange={() => toggleFinding(finding.id)}
                          />
                          <span className="finding-main">
                            <span className="finding-path" title={finding.path}>
                              {finding.path}
                            </span>
                            <span className="finding-reason">{finding.reason}</span>
                          </span>
                          {finding.permanent ? (
                            <Chip tone="danger" icon="alert" title="Cannot be restored">
                              Permanent
                            </Chip>
                          ) : null}
                          <span className="finding-size">{formatBytes(finding.sizeBytes)}</span>
                        </label>
                      ))}
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </Card>
      ) : null}

      {lastBatch ? (
        <Card>
          <div className="card-header">
            <span className="card-title">
              <Icon name="restore" size={15} />
              Last cleanup
            </span>
            <Chip tone={lastBatch.failures.length > 0 ? "warning" : "success"} icon={lastBatch.failures.length > 0 ? "alert" : "check"}>
              {lastBatch.removedCount} removed{lastBatch.failures.length > 0 ? `, ${lastBatch.failures.length} failed` : ""}
            </Chip>
          </div>
          <div className="card-body stack" style={{ gap: 10 }}>
            <div className="row-between">
              <span className="small muted">{lastBatch.restoreHint}</span>
              {lastBatch.restoreSupported ? (
                <Button
                  size="sm"
                  variant="teal"
                  icon="restore"
                  onClick={() => void restoreLastBatch()}
                >
                  Restore this batch
                </Button>
              ) : null}
            </div>
            {lastBatch.failures.length > 0 ? (
              <div className="warning-banner">
                <Icon name="alert" />
                <div className="small">
                  {lastBatch.failures.map((failure) => (
                    <div key={failure.path}>
                      <span className="mono">{failure.path}</span>: {failure.reason}
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        </Card>
      ) : null}

      {scan && scan.findings.length > 0 ? (
        <div className="review-bar">
          <div className="review-summary">
            <span className="review-count">
              {selectedFindings.length} of {scan.findings.length} items selected ·{" "}
              {formatBytes(selectedBytes)}
            </span>
            <span className="review-detail">
              {selectedPermanent.length > 0
                ? `${selectedPermanent.length} permanent item(s) need extra confirmation`
                : "Items go to the system trash or restorable quarantine"}
              {applyOp.running ? ` · ${applyOp.message ?? "working"}` : ""}
            </span>
          </div>
          <div className="row">
            <Button variant="ghost" icon="scan" loading={scanOp.running} onClick={() => void runScan()}>
              Rescan
            </Button>
            <Button
              variant="primary"
              icon="trash"
              loading={applyOp.running}
              disabled={selectedFindings.length === 0}
              onClick={startApply}
            >
              Apply reviewed cleanup
            </Button>
          </div>
        </div>
      ) : null}

      {applyOp.running ? (
        <Modal
          title="Applying cleanup"
          subtitle="Only the reviewed selection is being removed."
          onClose={() => undefined}
          footer={<span className="small muted">Cancellation stops between items and reports partial results.</span>}
        >
          <ProgressBar percent={applyOp.percent} label={applyOp.message ?? "Cleaning"} indeterminate={applyOp.percent === 0} />
        </Modal>
      ) : null}

      {confirmPermanent ? (
        <Modal
          title="Confirm permanent deletion"
          subtitle="These items cannot be restored by StableFrame."
          onClose={() => setConfirmPermanent(false)}
          footer={
            <>
              <Button variant="ghost" onClick={() => setConfirmPermanent(false)}>
                Cancel
              </Button>
              <Button
                variant="danger"
                icon="trash"
                disabled={!acknowledged || applyOp.running}
                loading={applyOp.running}
                onClick={() => {
                  setConfirmPermanent(false);
                  void applyCleanup(true);
                }}
              >
                Delete permanently
              </Button>
            </>
          }
        >
          <WarningBanner>
            {selectedPermanent.length} item(s), {formatBytes(selectedPermanent.reduce((sum, f) => sum + f.sizeBytes, 0))},
            will be deleted permanently from:
          </WarningBanner>
          <div className="list-rows" style={{ border: "1px solid var(--border)", borderRadius: 10, maxHeight: 220, overflowY: "auto" }}>
            {selectedPermanent.map((finding) => (
              <div key={finding.id} className="finding-row">
                <span className="finding-main">
                  <span className="finding-path">{finding.path}</span>
                  <span className="finding-reason">{finding.reason}</span>
                </span>
                <span className="finding-size">{formatBytes(finding.sizeBytes)}</span>
              </div>
            ))}
          </div>
          <label className="row" style={{ gap: 10, cursor: "pointer" }}>
            <input
              type="checkbox"
              className="checkbox"
              checked={acknowledged}
              onChange={(event) => setAcknowledged(event.target.checked)}
            />
            <span className="small">
              I understand these items cannot be recovered after deletion.
            </span>
          </label>
        </Modal>
      ) : null}
    </div>
  );
}
