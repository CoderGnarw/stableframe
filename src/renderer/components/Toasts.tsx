// Toast notifications with polite live region announcements.

import { useStore } from "../store/store";
import { Icon } from "./icons";

const ICONS = {
  success: "check" as const,
  error: "alert" as const,
  warning: "alert" as const,
  info: "info" as const,
};

export function Toasts() {
  const toasts = useStore((state) => state.toasts);
  const dismiss = useStore((state) => state.dismissToast);

  if (toasts.length === 0) return null;

  return (
    <div className="toast-stack" aria-live="polite" aria-atomic="false">
      {toasts.map((toast) => (
        <div key={toast.id} className={`toast toast-${toast.kind}`} role={toast.kind === "error" ? "alert" : "status"}>
          <span className={`activity-icon ${toast.kind === "success" ? "success" : toast.kind === "error" || toast.kind === "warning" ? toast.kind : "info"}`}>
            <Icon name={ICONS[toast.kind]} size={14} />
          </span>
          <div style={{ minWidth: 0 }}>
            <div className="toast-title">{toast.title}</div>
            {toast.detail ? <div className="toast-detail">{toast.detail}</div> : null}
          </div>
          <button
            type="button"
            className="toast-close"
            onClick={() => dismiss(toast.id)}
            aria-label="Dismiss notification"
          >
            <Icon name="close" size={13} />
          </button>
        </div>
      ))}
    </div>
  );
}
