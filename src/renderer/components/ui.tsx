// Shared UI primitives. Every status pairs color with an icon or text so
// meaning never depends on color alone.

import type { ButtonHTMLAttributes, HTMLAttributes, ReactNode } from "react";
import { Icon, type IconName } from "./icons";

export function Spinner({ label }: { label?: string }) {
  return (
    <>
      <span className="spinner" role="status" aria-label={label ?? "Working"} />
      {label ? <span className="sr-only">{label}</span> : null}
    </>
  );
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "default" | "primary" | "teal" | "ghost" | "danger";
  size?: "sm" | "md" | "lg";
  icon?: IconName;
  loading?: boolean;
}

export function Button({
  variant = "default",
  size = "md",
  icon,
  loading,
  children,
  className = "",
  disabled,
  ...rest
}: ButtonProps) {
  const variantClass =
    variant === "primary"
      ? "btn-primary"
      : variant === "teal"
        ? "btn-teal"
        : variant === "ghost"
          ? "btn-ghost"
          : variant === "danger"
            ? "btn-danger"
            : "";
  const sizeClass = size === "sm" ? "btn-sm" : size === "lg" ? "btn-lg" : "";
  return (
    <button
      type="button"
      className={`btn ${variantClass} ${sizeClass} ${className}`.trim()}
      disabled={disabled || loading}
      {...rest}
    >
      {loading ? <span className="spinner" aria-hidden="true" /> : icon ? <Icon name={icon} /> : null}
      {children}
    </button>
  );
}

export type ChipTone = "neutral" | "success" | "warning" | "danger" | "info" | "accent" | "teal";

export function Chip({
  tone = "neutral",
  icon,
  children,
  title,
}: {
  tone?: ChipTone;
  icon?: IconName;
  children: ReactNode;
  title?: string;
}) {
  const toneClass = tone === "neutral" ? "" : `chip-${tone}`;
  return (
    <span className={`chip ${toneClass}`.trim()} title={title}>
      {icon ? <Icon name={icon} size={11} className="chip-icon" /> : <span className="chip-dot" aria-hidden="true" />}
      {children}
    </span>
  );
}

/** Status chip for update states: icon plus label, never color alone. */
export function StatusChip({ status }: { status: string }) {
  switch (status) {
    case "available":
      return (
        <Chip tone="accent" icon="download">
          Available
        </Chip>
      );
    case "downloading":
      return (
        <Chip tone="teal" icon="download">
          Downloading
        </Chip>
      );
    case "downloaded":
      return (
        <Chip tone="teal" icon="check">
          Downloaded
        </Chip>
      );
    case "installing":
      return (
        <Chip tone="teal" icon="install">
          Installing
        </Chip>
      );
    case "installed":
      return (
        <Chip tone="success" icon="check">
          Installed
        </Chip>
      );
    case "failed":
      return (
        <Chip tone="danger" icon="alert">
          Failed
        </Chip>
      );
    case "blocked":
      return (
        <Chip tone="danger" icon="lock">
          Blocked
        </Chip>
      );
    case "deferred":
      return (
        <Chip tone="warning" icon="clock">
          Deferred
        </Chip>
      );
    default:
      return <Chip tone="neutral">{status}</Chip>;
  }
}

export function Card({
  children,
  className = "",
  pad,
  ...rest
}: { children: ReactNode; className?: string; pad?: boolean } & HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={`card ${pad ? "pad" : ""} ${className}`.trim()} {...rest}>
      {children}
    </div>
  );
}

export function ProgressBar({
  percent,
  label,
  indeterminate,
  teal,
}: {
  percent: number;
  label?: string;
  indeterminate?: boolean;
  teal?: boolean;
}) {
  const clamped = Math.max(0, Math.min(100, percent));
  return (
    <div role="progressbar" aria-valuenow={Math.round(clamped)} aria-valuemin={0} aria-valuemax={100} aria-label={label}>
      {label ? (
        <div className="progress-label">
          <span>{label}</span>
          <span>{indeterminate ? "" : `${Math.round(clamped)}%`}</span>
        </div>
      ) : null}
      <div className="progress">
        <div
          className={`progress-bar ${teal ? "teal" : ""}`.trim()}
          style={{ width: indeterminate ? "100%" : `${clamped}%` }}
        />
        {indeterminate ? <div className="progress-indeterminate" /> : null}
      </div>
    </div>
  );
}

export function Modal({
  title,
  subtitle,
  onClose,
  children,
  footer,
  wide,
  labelledBy,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
  labelledBy?: string;
}) {
  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className={`modal ${wide ? "wide" : ""}`.trim()}
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy ?? "modal-title"}
      >
        <div className="modal-header">
          <div>
            <h2 id={labelledBy ?? "modal-title"}>{title}</h2>
            {subtitle ? <p className="page-subtitle small">{subtitle}</p> : null}
          </div>
          <Button variant="ghost" size="sm" icon="close" onClick={onClose} aria-label="Close dialog" />
        </div>
        <div className="modal-body">{children}</div>
        {footer ? <div className="modal-footer">{footer}</div> : null}
      </div>
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: IconName;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="empty-state">
      <div className="empty-icon">
        <Icon name={icon} size={22} />
      </div>
      <div className="empty-title">{title}</div>
      <p className="empty-desc">{description}</p>
      {action}
    </div>
  );
}

export function ErrorBanner({ children }: { children: ReactNode }) {
  return (
    <div className="error-banner" role="alert">
      <Icon name="alert" />
      <div>{children}</div>
    </div>
  );
}

export function WarningBanner({ children }: { children: ReactNode }) {
  return (
    <div className="warning-banner" role="status">
      <Icon name="alert" />
      <div>{children}</div>
    </div>
  );
}

export function InfoBanner({ children }: { children: ReactNode }) {
  return (
    <div className="info-banner" role="note">
      <Icon name="info" />
      <div>{children}</div>
    </div>
  );
}

export function Switch({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
}) {
  return (
    <label className="switch">
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        aria-label={label}
      />
      <span className="switch-track">
        <span className="switch-thumb" />
      </span>
    </label>
  );
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  ariaLabel,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (next: T) => void;
  ariaLabel: string;
}) {
  return (
    <div className="segmented" role="group" aria-label={ariaLabel}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          className={option.value === value ? "active" : ""}
          onClick={() => onChange(option.value)}
          aria-pressed={option.value === value}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

export function DemoBadge() {
  return (
    <span className="demo-badge" title="Results come from sample data, not your system">
      <Icon name="info" size={11} />
      Demo data
    </span>
  );
}

export function RiskBadge({ risk }: { risk: "low" | "medium" | "high" }) {
  const label = risk === "low" ? "Low risk" : risk === "medium" ? "Medium risk" : "High risk";
  return <span className={`risk risk-${risk}`}>{label}</span>;
}
