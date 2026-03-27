"use client";

import * as React from "react";

export type NotificationType =
  | "VERIFICATION_ASSIGNED"
  | "VERIFICATION_REMINDER_3_DAYS"
  | "VERIFICATION_REMINDER_7_DAYS"
  | "VERIFICATION_REMINDER_14_DAYS"
  | "CHANGE_REQUEST_APPROVED"
  | "CHANGE_REQUEST_REJECTED"
  | "TARIFF_CHANGE_AFFECTING_THC"
  | "STANDARD_NEEDS_REVERIFICATION";

export type NotificationItem = {
  id: string;
  type: NotificationType;
  title: string;
  message: string;
  createdAt: string;
  readAt: string | null;
  link?: string | null;
  priority?: "low" | "medium" | "high" | "urgent";
};

type NotificationsResponse = {
  notifications: NotificationItem[];
};

type NotificationBellProps = {
  className?: string;
  viewAllHref?: string;
  maxVisible?: number;
};

function cn(...parts: Array<string | false | null | undefined>) {
  return parts.filter(Boolean).join(" ");
}

function fmtTime(iso: string) {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return iso;
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(t));
}

function typeLabel(type: NotificationType) {
  switch (type) {
    case "VERIFICATION_ASSIGNED":
      return "Verification assigned to you";
    case "VERIFICATION_REMINDER_3_DAYS":
      return "Verification reminder (3 days pending)";
    case "VERIFICATION_REMINDER_7_DAYS":
      return "Verification reminder (7 days pending)";
    case "VERIFICATION_REMINDER_14_DAYS":
      return "Verification reminder (14 days pending)";
    case "CHANGE_REQUEST_APPROVED":
      return "Change request approved";
    case "CHANGE_REQUEST_REJECTED":
      return "Change request rejected";
    case "TARIFF_CHANGE_AFFECTING_THC":
      return "Tariff change affecting your THCs";
    case "STANDARD_NEEDS_REVERIFICATION":
      return "Standard needs re-verification";
    default:
      return "Notification";
  }
}

function BellIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path d="M18 8a6 6 0 10-12 0c0 7-3 7-3 7h18s-3 0-3-7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M13.73 21a2 2 0 01-3.46 0" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

async function fetchNotifications(signal?: AbortSignal) {
  const res = await fetch("/api/notifications", { method: "GET", credentials: "include", signal, cache: "no-store" });
  if (!res.ok) throw new Error(`Failed to load notifications (${res.status})`);
  const data = (await res.json()) as NotificationsResponse;
  return data.notifications ?? [];
}

async function markNotificationRead(id: string) {
  const res = await fetch(`/api/notifications/${encodeURIComponent(id)}/read`, {
    method: "PUT",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
  });
  if (!res.ok) throw new Error(`Failed to mark notification read (${res.status})`);
}

export function NotificationBell({ className, viewAllHref = "/notifications", maxVisible = 8 }: NotificationBellProps) {
  const [open, setOpen] = React.useState(false);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [items, setItems] = React.useState<NotificationItem[]>([]);
  const rootRef = React.useRef<HTMLDivElement | null>(null);

  const unreadCount = React.useMemo(() => items.filter((n) => !n.readAt).length, [items]);

  React.useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    setLoading(true);
    setError(null);

    fetchNotifications(controller.signal)
      .then((next) => {
        if (!cancelled) setItems(next);
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof Error ? e.message : "Failed to load notifications");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, []);

  React.useEffect(() => {
    function onMouseDown(e: MouseEvent) {
      if (!open) return;
      const root = rootRef.current;
      if (!root) return;
      if (e.target instanceof Node && root.contains(e.target)) return;
      setOpen(false);
    }
    document.addEventListener("mousedown", onMouseDown);
    return () => document.removeEventListener("mousedown", onMouseDown);
  }, [open]);

  React.useEffect(() => {
    // Optional real-time updates. Set NEXT_PUBLIC_NOTIFICATIONS_WS_URL if available.
    const wsUrl = process.env.NEXT_PUBLIC_NOTIFICATIONS_WS_URL;
    if (!wsUrl) return;
    let ws: WebSocket | null = null;
    try {
      ws = new WebSocket(wsUrl);
      ws.onmessage = (event) => {
        try {
          const payload = JSON.parse(String(event.data)) as { type?: string; notification?: NotificationItem };
          if (payload.type === "notification.created" && payload.notification) {
            setItems((prev) => [payload.notification!, ...prev]);
          }
          if (payload.type === "notification.read" && payload.notification?.id) {
            setItems((prev) =>
              prev.map((x) => (x.id === payload.notification!.id ? { ...x, readAt: payload.notification!.readAt ?? new Date().toISOString() } : x)),
            );
          }
        } catch {
          // Ignore malformed payloads.
        }
      };
    } catch {
      // Ignore WS setup errors.
    }
    return () => {
      if (ws) ws.close();
    };
  }, []);

  const onClickNotification = async (item: NotificationItem) => {
    if (!item.readAt) {
      setItems((prev) => prev.map((x) => (x.id === item.id ? { ...x, readAt: new Date().toISOString() } : x)));
      try {
        await markNotificationRead(item.id);
      } catch {
        setItems((prev) => prev.map((x) => (x.id === item.id ? { ...x, readAt: null } : x)));
      }
    }
    if (item.link) window.location.assign(item.link);
  };

  return (
    <div ref={rootRef} className={cn("relative", className)}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={cn(
          "relative inline-flex h-10 w-10 items-center justify-center rounded-xl border border-gray-200 bg-gray-50 text-gray-700",
          "hover:bg-gray-100 hover:border-gray-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400",
        )}
        aria-label="Notifications"
        aria-haspopup="menu"
        aria-expanded={open}
      >
        <BellIcon className="h-5 w-5" />
        {unreadCount > 0 ? (
          <span className="absolute -right-1 -top-1 inline-flex min-w-[1.1rem] items-center justify-center rounded-full border border-white bg-red-600 px-1 text-[10px] font-semibold leading-4 text-white">
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        ) : null}
      </button>

      {open ? (
        <div role="menu" className="absolute right-0 z-50 mt-2 w-[360px] overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-xl">
          <div className="flex items-center justify-between border-b border-gray-200 px-3 py-2">
            <div className="text-sm font-semibold text-gray-900">Notifications</div>
            <div className="text-xs text-gray-500">{unreadCount} unread</div>
          </div>

          <div className="max-h-[420px] overflow-auto">
            {loading ? (
              <div className="px-3 py-4 text-sm text-gray-500">Loading...</div>
            ) : error ? (
              <div className="px-3 py-4 text-sm text-red-700">{error}</div>
            ) : items.length === 0 ? (
              <div className="px-3 py-4 text-sm text-gray-500">No notifications.</div>
            ) : (
              items.slice(0, maxVisible).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => void onClickNotification(item)}
                  className={cn(
                    "w-full border-b border-gray-100 px-3 py-3 text-left hover:bg-gray-50 last:border-b-0",
                    !item.readAt ? "bg-sky-50/40" : "bg-white",
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-gray-900">{typeLabel(item.type)}</div>
                      <div className="mt-1 text-sm text-gray-700">{item.title}</div>
                      <div className="mt-1 text-xs text-gray-600">{item.message}</div>
                    </div>
                    {!item.readAt ? <span className="mt-1 h-2 w-2 rounded-full bg-sky-500" aria-hidden /> : null}
                  </div>
                  <div className="mt-2 text-[11px] text-gray-500">{fmtTime(item.createdAt)}</div>
                </button>
              ))
            )}
          </div>

          <div className="border-t border-gray-200 px-3 py-2">
            <a href={viewAllHref} className="text-xs font-semibold text-slate-700 hover:text-slate-600">
              View all
            </a>
          </div>
        </div>
      ) : null}
    </div>
  );
}

/**
 * Backend integration notes:
 * - Persist notifications in DB table, e.g. Notification(id, userId, type, title, message, link, readAt, createdAt).
 * - GET /api/notifications: return recent notifications for authenticated user.
 * - PUT /api/notifications/:id/read: mark readAt for that notification.
 * - WebSocket optional event types:
 *   - notification.created: { notification }
 *   - notification.read: { notification: { id, readAt } }
 *
 * Email notification strategy:
 * - Daily digest: pending verifications summary per manager.
 * - Immediate emails: urgent reminders (e.g. 14+ day pending / urgent priority).
 * - Weekly summary: approvals, rejections, outstanding queue by THC/TC manager.
 */

