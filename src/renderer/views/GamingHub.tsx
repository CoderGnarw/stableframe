// Gaming Hub: the default screen. Libraries, updates, storage opportunities,
// and the primary scan and update actions.

import { useStore } from "../store/store";
import { formatBytes, formatRelative } from "../../shared/format";
import { Icon } from "../components/icons";
import {
  Button,
  Card,
  Chip,
  DemoBadge,
  EmptyState,
  InfoBanner,
  ProgressBar,
} from "../components/ui";

export function GamingHub() {
  const games = useStore((state) => state.games);
  const gamesScan = useStore((state) => state.gamesScan);
  const scanGames = useStore((state) => state.scanGames);
  const updates = useStore((state) => state.updates);
  const updateCheck = useStore((state) => state.updateCheck);
  const checkUpdates = useStore((state) => state.checkUpdates);
  const setView = useStore((state) => state.setView);
  const info = useStore((state) => state.info);
  const activity = useStore((state) => state.activity);
  const net = useStore((state) => state.net);
  const pushToast = useStore((state) => state.pushToast);

  const gameUpdates = games?.games.filter((game) => game.updateAvailable) ?? [];
  const detected = games?.launchers.filter((launcher) => launcher.detected) ?? [];
  const external = detected.filter((launcher) => launcher.support === "external");
  const totalSize = games?.games.reduce((sum, game) => sum + game.sizeBytes, 0) ?? 0;
  const availableUpdates = updates.filter(
    (item) => item.status === "available" || item.status === "downloaded",
  ).length;

  const offline = net.state === "offline";

  return (
    <div className="stack">
      <div className="page-header">
        <div>
          <h1>Gaming Hub</h1>
          <p className="page-subtitle">
            Your game libraries, pending updates, and storage opportunities in one place.
          </p>
        </div>
        <div className="page-actions">
          {info?.demo ? <DemoBadge /> : null}
          <Button
            variant="default"
            icon="scan"
            loading={gamesScan.running}
            onClick={() => void scanGames()}
          >
            {gamesScan.running ? "Scanning" : games ? "Rescan libraries" : "Scan libraries"}
          </Button>
          <Button
            variant="primary"
            icon="updates"
            loading={updateCheck.running}
            disabled={offline}
            title={offline ? "Update checks need a connection" : undefined}
            onClick={() => void checkUpdates()}
          >
            {updateCheck.running ? "Checking" : "Check for updates"}
          </Button>
        </div>
      </div>

      {offline ? (
        <InfoBanner>
          Offline mode: local library scans and cleanup still work. Update checks and downloads
          resume when the connection returns.
        </InfoBanner>
      ) : null}

      {gamesScan.running ? (
        <Card pad>
          <ProgressBar
            percent={gamesScan.percent}
            label={gamesScan.message ?? "Scanning libraries"}
            indeterminate={gamesScan.percent === 0}
          />
          <p className="small muted" style={{ marginTop: 8 }}>
            Reading local launcher files. Nothing is downloaded during a library scan.
          </p>
        </Card>
      ) : null}

      {gamesScan.error ? (
        <div className="error-banner" role="alert">
          <Icon name="alert" />
          <div>
            <strong>Library scan failed.</strong> {gamesScan.error}
          </div>
        </div>
      ) : null}

      {!games && !gamesScan.running ? (
        <Card>
          <EmptyState
            icon="hub"
            title="No library scan yet"
            description="StableFrame reads local launcher files to list your games and update status. Scanning never changes game files."
            action={
              <Button variant="primary" icon="scan" onClick={() => void scanGames()}>
                Scan libraries
              </Button>
            }
          />
        </Card>
      ) : null}

      {games ? (
        <>
          <div className="grid-4">
            <Card className="stat-card">
              <span className="stat-label">
                <Icon name="hub" size={14} />
                Games detected
              </span>
              <span className="stat-value">{games.games.length}</span>
              <span className="stat-hint">across {detected.length} launcher(s)</span>
            </Card>
            <Card className="stat-card teal">
              <span className="stat-label">
                <Icon name="updates" size={14} />
                Game updates
              </span>
              <span className="stat-value">{gameUpdates.length}</span>
              <span className="stat-hint">
                {gameUpdates.length > 0 ? "applied through the owning launcher" : "libraries are current"}
              </span>
            </Card>
            <Card className="stat-card">
              <span className="stat-label">
                <Icon name="download" size={14} />
                All updates pending
              </span>
              <span className="stat-value">{availableUpdates}</span>
              <span className="stat-hint">games, apps, OS, drivers</span>
            </Card>
            <Card className="stat-card teal">
              <span className="stat-label">
                <Icon name="drive" size={14} />
                Library size
              </span>
              <span className="stat-value">{formatBytes(totalSize)}</span>
              <span className="stat-hint">installed game files</span>
            </Card>
          </div>

          <div className="grid-2">
            <Card>
              <div className="card-header">
                <span className="card-title">
                  <Icon name="shield" size={15} />
                  Launchers and coverage
                </span>
                <Chip tone="neutral" icon="info">
                  {detected.length} detected
                </Chip>
              </div>
              <div className="card-body">
                <div className="launcher-grid">
                  {detected.map((launcher) => (
                    <div key={launcher.id} className="card launcher-card hoverable">
                      <div className="launcher-head">
                        <span className="launcher-name">{launcher.name}</span>
                        {launcher.support === "native" ? (
                          <Chip tone="success" icon="check">
                            Native
                          </Chip>
                        ) : (
                          <Chip tone="warning" icon="external">
                            External
                          </Chip>
                        )}
                      </div>
                      <span className="launcher-note">{launcher.coverageNote}</span>
                      <span className="small dim">
                        {launcher.gameCount > 0
                          ? `${launcher.gameCount} game(s) listed`
                          : "Updates run in the launcher itself"}
                      </span>
                    </div>
                  ))}
                </div>
                {games.notDetected.length > 0 ? (
                  <p className="small muted" style={{ marginTop: 12 }}>
                    Not installed here: {games.notDetected.join(", ")}.
                  </p>
                ) : null}
                <div style={{ marginTop: 12 }}>
                  <InfoBanner>
                    StableFrame does not claim coverage for every launcher. Unsupported launchers
                    are listed with an explanation instead of missing silently.
                  </InfoBanner>
                </div>
              </div>
            </Card>

            <Card>
              <div className="card-header">
                <span className="card-title">
                  <Icon name="updates" size={15} />
                  Storage opportunities
                </span>
                <Button variant="ghost" size="sm" onClick={() => setView("cleanup")}>
                  Open cleanup
                </Button>
              </div>
              <div className="card-body stack" style={{ gap: 12 }}>
                <div className="row-between">
                  <div>
                    <div className="small muted">Temporary files, caches, and old installers</div>
                    <strong>Review before removal</strong>
                  </div>
                  <Chip tone="teal" icon="scan">
                    Dry run first
                  </Chip>
                </div>
                <p className="small muted">
                  Cleanup scans only known locations, shows exactly what would be removed, and
                  moves items to the system trash where possible. Nothing runs in the background.
                </p>
                <div className="row">
                  <Button variant="teal" icon="cleanup" onClick={() => setView("cleanup")}>
                    Review cleanup
                  </Button>
                  {external.length > 0 ? (
                    <span className="small dim">
                      {external.map((launcher) => launcher.name).join(", ")}: updates stay external
                    </span>
                  ) : null}
                </div>
              </div>
            </Card>
          </div>

          <Card>
            <div className="card-header">
              <span className="card-title">
                <Icon name="hub" size={15} />
                Installed games
              </span>
              <div className="row">
                {gameUpdates.length > 0 ? (
                  <Chip tone="accent" icon="download">
                    {gameUpdates.length} update(s)
                  </Chip>
                ) : (
                  <Chip tone="success" icon="check">
                    Up to date
                  </Chip>
                )}
                <Button variant="ghost" size="sm" onClick={() => setView("updates")}>
                  All updates
                </Button>
              </div>
            </div>
            {games.games.length === 0 ? (
              <EmptyState
                icon="folder"
                title="No games found"
                description="Install a supported launcher or game, then rescan. StableFrame only lists games it can verify from local launcher files."
                action={
                  <Button variant="default" icon="scan" onClick={() => void scanGames()}>
                    Rescan
                  </Button>
                }
              />
            ) : (
              <div className="list-rows">
                {games.games.map((game) => {
                  const launcher = games.launchers.find((entry) => entry.id === game.launcherId);
                  return (
                    <div key={game.id} className="game-row">
                      <span className="game-icon" aria-hidden="true">
                        {game.title.slice(0, 2).toUpperCase()}
                      </span>
                      <div className="game-main">
                        <span className="game-title">{game.title}</span>
                        <span className="game-meta">
                          <span>{launcher?.name ?? game.launcherId}</span>
                          <span aria-hidden="true">·</span>
                          <span>{formatBytes(game.sizeBytes)}</span>
                          {game.lastPlayed ? (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>Played {formatRelative(game.lastPlayed)}</span>
                            </>
                          ) : null}
                          {game.savesManagedByLauncher ? (
                            <Chip tone="neutral" icon="lock" title="StableFrame never touches launcher managed saves">
                              Saves protected
                            </Chip>
                          ) : null}
                        </span>
                      </div>
                      <div className="update-actions">
                        {game.updateAvailable ? (
                          <>
                            <Chip tone="accent" icon="download">
                              Update ready
                            </Chip>
                            <Button
                              size="sm"
                              variant="primary"
                              icon="external"
                              onClick={() =>
                                pushToast({
                                  kind: "info",
                                  title: `Open ${launcher?.name ?? "the launcher"} to update`,
                                  detail: `${game.title} updates inside its launcher. StableFrame does not modify game files directly.`,
                                })
                              }
                            >
                              Update
                            </Button>
                          </>
                        ) : (
                          <Chip tone="success" icon="check">
                            Current
                          </Chip>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>

          <Card>
            <div className="card-header">
              <span className="card-title">
                <Icon name="activity" size={15} />
                Recent activity
              </span>
              <Button variant="ghost" size="sm" onClick={() => setView("activity")}>
                View all
              </Button>
            </div>
            {activity.length === 0 ? (
              <div className="card-body small muted">Nothing recorded yet.</div>
            ) : (
              <div className="list-rows">
                {activity.slice(0, 4).map((entry) => (
                  <div key={entry.id} className="activity-item">
                    <span className={`activity-icon ${entry.level}`}>
                      <Icon
                        name={
                          entry.level === "error"
                            ? "alert"
                            : entry.level === "warning"
                              ? "alert"
                              : entry.level === "success"
                                ? "check"
                                : "info"
                        }
                        size={14}
                      />
                    </span>
                    <div className="activity-body">
                      <div className="activity-title">{entry.title}</div>
                      {entry.detail ? <div className="activity-detail">{entry.detail}</div> : null}
                    </div>
                    <span className="activity-time">{formatRelative(entry.at)}</span>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </>
      ) : null}
    </div>
  );
}
