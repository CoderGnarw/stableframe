// First-run onboarding: scope, safety model, cleanup choices, privacy.
// Cleanup categories are chosen here the first time and editable later in
// Settings.

import { useState } from "react";
import { useStore } from "../store/store";
import { Button, RiskBadge } from "./ui";

const STEPS = ["Welcome", "Safety model", "Cleanup choices", "Privacy"] as const;

export function Onboarding() {
  const categories = useStore((state) => state.cleanupCategories);
  const settings = useStore((state) => state.settings);
  const saveSettings = useStore((state) => state.saveSettings);
  const complete = useStore((state) => state.completeOnboarding);

  const [step, setStep] = useState(0);
  const [selected, setSelected] = useState<string[]>(
    settings?.cleanup.selectedCategoryIds.length
      ? settings.cleanup.selectedCategoryIds
      : categories.filter((category) => category.defaultSelected).map((category) => category.id),
  );
  const [busy, setBusy] = useState(false);

  const toggle = (id: string) => {
    setSelected((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
    );
  };

  const finish = async () => {
    setBusy(true);
    try {
      await saveSettings({ cleanup: { ...(settings?.cleanup ?? { excludedPaths: [], preferTrash: true, categoryDefaults: {} }), selectedCategoryIds: selected } });
      await complete();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="onboarding-shell">
      <div className="onboarding-card" role="dialog" aria-modal="true" aria-labelledby="onboarding-title">
        <div className="row-between">
          <span className="onboarding-step">
            Step {step + 1} of {STEPS.length}: {STEPS[step]}
          </span>
          <div className="step-dots" aria-hidden="true">
            {STEPS.map((name, index) => (
              <span key={name} className={`step-dot ${index === step ? "active" : ""}`.trim()} />
            ))}
          </div>
        </div>

        <div className="onboarding-content">
        {step === 0 ? (
          <>
            <h1 className="onboarding-title" id="onboarding-title">
              Welcome to StableFrame
            </h1>
            <p className="onboarding-body">
              StableFrame keeps your gaming PC maintained: it checks games, apps, the operating
              system, and drivers for updates, and it cleans up temporary files you can review
              before anything is removed.
            </p>
            <ul className="onboarding-list">
              <li>Gaming maintenance first, with a compact system overview second.</li>
              <li>Free and open source. No accounts, no telemetry, no uploads of your data.</li>
              <li>Works on Windows, macOS, and Linux with platform specific behavior.</li>
              <li>Runs in demo mode first so you can explore without touching your system.</li>
            </ul>
          </>
        ) : null}

        {step === 1 ? (
          <>
            <h1 className="onboarding-title" id="onboarding-title">
              How StableFrame stays safe
            </h1>
            <ul className="onboarding-list">
              <li>Updates come only from official stores, package managers, launchers, and documented vendor feeds.</li>
              <li>Drivers install only when the package is signed and its source can be verified.</li>
              <li>Cleanup is a dry run first: you review categories, findings, and sizes before any deletion.</li>
              <li>Removed files go to your system trash or a restorable quarantine when possible.</li>
              <li>Administrator approval is requested only when an action truly needs it, with the reason shown.</li>
              <li>StableFrame never deletes documents, save games, or files it cannot identify with confidence.</li>
            </ul>
          </>
        ) : null}

        {step === 2 ? (
          <>
            <h1 className="onboarding-title" id="onboarding-title">
              Choose your cleanup categories
            </h1>
            <p className="onboarding-body">
              Conservative defaults are preselected. You can change these at any time in Settings,
              and you will still review every scan result before cleanup runs.
            </p>
            <div className="category-list">
              {categories.map((category) => {
                const checked = selected.includes(category.id);
                return (
                  <label key={category.id} className={`category-item ${checked ? "selected" : ""}`.trim()}>
                    <input
                      type="checkbox"
                      className="checkbox"
                      checked={checked}
                      onChange={() => toggle(category.id)}
                    />
                    <span className="category-body">
                      <span className="category-name">
                        {category.label}
                        <RiskBadge risk={category.risk} />
                        {category.mode === "permanent" ? (
                          <span className="chip chip-danger">Permanent</span>
                        ) : null}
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
          </>
        ) : null}

        {step === 3 ? (
          <>
            <h1 className="onboarding-title" id="onboarding-title">
              Network and privacy
            </h1>
            <p className="onboarding-body">StableFrame only connects when you ask it to:</p>
            <ul className="onboarding-list">
              <li>Update checks and downloads, from the sources shown next to each item.</li>
              <li>A short connectivity check when you start a network action or press retry.</li>
              <li>No analytics, no crash uploads, no accounts, no device identifiers stored or sent.</li>
            </ul>
            <p className="onboarding-body">
              Local scans, cleanup review, activity history, and settings all work offline. The full
              connection list lives in Settings under Privacy and network.
            </p>
          </>
        ) : null}
        </div>

        <div className="onboarding-footer">
          <div className="row">
            <Button
              variant="ghost"
              onClick={() => setStep((current) => Math.max(0, current - 1))}
              disabled={step === 0}
            >
              Back
            </Button>
            {step === 2 ? (
              <span className="small muted">{selected.length} of {categories.length} categories selected</span>
            ) : null}
          </div>
          {step < STEPS.length - 1 ? (
            <Button
              variant="primary"
              onClick={() => setStep((current) => current + 1)}
              icon="chevron-right"
            >
              Continue
            </Button>
          ) : (
            <Button variant="primary" loading={busy} onClick={() => void finish()} icon="check">
              Start using StableFrame
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
