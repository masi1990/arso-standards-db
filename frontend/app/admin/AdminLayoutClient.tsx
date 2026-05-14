"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { THCTreeView } from "@/components/technical/THCTreeView";

type AdminRole = "SUPER_ADMIN" | "STANDARD_MANAGER" | "TC_MANAGER";

type AdminUser = {
  id: string;
  email: string;
  role: AdminRole;
  firstName?: string | null;
  lastName?: string | null;
  contactPhone?: string | null;
  isActive?: boolean;
  thcs?: Array<{ id: string; code: string; name: string; color: string | null; assignedAt?: string | null }>;
  verificationStats?: {
    verificationsCompleted: number;
    avgVerificationTimeMs: number | null;
  };
};

function cn(...parts: Array<string | false | null | undefined>) {
  return parts.filter(Boolean).join(" ");
}

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url, {
    method: "GET",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
  });

  if (!res.ok) {
    const body = await res.json().catch(() => null);
    const err: any = new Error(body?.message ?? body?.error ?? `Request failed (${res.status})`);
    err.status = res.status;
    err.payload = body;
    throw err;
  }

  return (await res.json()) as T;
}

function BellIcon({ className }: { className?: string }) {
  return (
    <svg className={className ?? "h-5 w-5"} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M18 8a6 6 0 10-12 0c0 7-3 7-3 7h18s-3 0-3-7"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M13.73 21a2 2 0 01-3.46 0"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function LogoutIcon({ className }: { className?: string }) {
  return (
    <svg className={className ?? "h-5 w-5"} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M10 17l5-5-5-5"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path d="M15 12H3" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <path
        d="M21 12a9 9 0 01-9 9"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M21 12a9 9 0 00-9-9"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function roleLabel(role: AdminRole) {
  return role === "SUPER_ADMIN" ? "Super Admin" : role === "STANDARD_MANAGER" ? "Standard Manager" : "TC Manager";
}

export function AdminLayoutClient({
  adminId,
  initialRole,
  children,
}: {
  adminId: string;
  initialRole: AdminRole;
  children: ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();

  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            refetchOnWindowFocus: true,
            retry: (failureCount, error: any) => {
              const status = error?.status;
              if (status === 401 || status === 403) return false;
              return failureCount < 1;
            },
          },
        },
      }),
  );

  return (
    <QueryClientProvider client={queryClient}>
      <AdminLayoutInner adminId={adminId} initialRole={initialRole} pathname={pathname} router={router}>
        {children}
      </AdminLayoutInner>
    </QueryClientProvider>
  );
}

function AdminLayoutInner({
  adminId,
  initialRole,
  pathname,
  router,
  children,
}: {
  adminId: string;
  initialRole: AdminRole;
  pathname: string;
  router: ReturnType<typeof useRouter>;
  children: ReactNode;
}) {
  const [profileOpen, setProfileOpen] = React.useState(false);

  const adminUserQuery = useQuery<AdminUser>({
    queryKey: ["adminUser", adminId],
    queryFn: () => fetchJson<AdminUser>(`/api/admin/users/${encodeURIComponent(adminId)}`),
    initialData: undefined,
  });
  const adminUser = adminUserQuery.data;
  const authStatus = (adminUserQuery.error as any)?.status;
  const isAuthError = authStatus === 401 || authStatus === 403;

  React.useEffect(() => {
    if (!isAuthError) return;
    const next = encodeURIComponent(pathname.startsWith("/") ? pathname : "/admin/dashboard");
    window.location.assign(`/admin/login?next=${next}`);
  }, [isAuthError, pathname]);

  const role = (adminUser?.role ?? initialRole) as AdminRole;

  const unreadCountQuery = useQuery<{ unreadCount: number }>({
    queryKey: ["adminNotificationsUnread"],
    queryFn: async () => {
      try {
        // Endpoint may not exist yet; treat it as 0 unread.
        const res = await fetch(`/api/admin/notifications/unread`, { method: "GET", credentials: "include" });
        if (!res.ok) return { unreadCount: 0 };
        const json = await res.json().catch(() => null);
        const n = json?.unreadCount;
        return { unreadCount: typeof n === "number" && Number.isFinite(n) ? n : 0 };
      } catch {
        return { unreadCount: 0 };
      }
    },
    initialData: { unreadCount: 0 },
    enabled: !isAuthError,
  });

  const unreadCount = unreadCountQuery.data?.unreadCount ?? 0;

  const menu = useMemo(() => {
    const base = [
      { href: "/admin/dashboard", label: "Dashboard", roles: ["SUPER_ADMIN", "STANDARD_MANAGER", "TC_MANAGER"] as AdminRole[] },
    ];

    const userMgmt = { href: "/admin/users", label: "User Management", roles: ["SUPER_ADMIN"] as AdminRole[] };
    const thcs = { href: "/admin/thcs", label: "SHS Management", roles: ["SUPER_ADMIN", "STANDARD_MANAGER", "TC_MANAGER"] as AdminRole[] };
    const tcs = { href: "/admin/tcs", label: "TC Management", roles: ["SUPER_ADMIN", "STANDARD_MANAGER", "TC_MANAGER"] as AdminRole[] };
    const verifications = {
      href: "/admin/verifications",
      label: "Pending Verifications",
      roles: [] as AdminRole[],
    };
    const standards = {
      href: "/admin/standards",
      label: "Standards",
      roles: ["SUPER_ADMIN", "STANDARD_MANAGER", "TC_MANAGER"] as AdminRole[],
    };
    const tariffCatalog = {
      href: "/admin/tariff-catalog",
      label: "HS / Tariff",
      roles: ["SUPER_ADMIN", "STANDARD_MANAGER"] as AdminRole[],
    };
    const reports = { href: "/admin/reports", label: "Reports", roles: ["SUPER_ADMIN", "STANDARD_MANAGER", "TC_MANAGER"] as AdminRole[] };

    return [...base, userMgmt, thcs, tcs, standards, tariffCatalog, verifications, reports]
      .filter((x) => x.roles.includes(role))
      .map((x) => ({ href: x.href, label: x.label }));
  }, [role]);

  React.useEffect(() => {
    const isInAllowedSection = menu.some((m) => pathname === m.href || pathname.startsWith(`${m.href}/`));
    const allowedAlways = pathname === "/admin/dashboard" || pathname.startsWith("/admin/dashboard?");
    if (!isInAllowedSection && !allowedAlways) {
      const fallback = menu[0]?.href ?? "/admin/dashboard";
      router.replace(fallback);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [menu, pathname]);

  const onLogout = async () => {
    try {
      const res = await fetch("/api/admin/logout", { method: "POST", credentials: "include" });
      if (!res.ok) {
        // ignore
      }
    } finally {
      // Public site home (all admin roles).
      window.location.assign("/");
    }
  };

  const profileName = adminUser
    ? `${(adminUser.firstName ?? "").trim()} ${(adminUser.lastName ?? "").trim()}`.trim() || adminUser.email
    : "Admin";

  if (isAuthError) return null;

  return (
    <div className="min-h-screen bg-gray-50">
      <div className="flex">
        <aside className="w-72 shrink-0 border-r border-gray-200 bg-white">
          <div className="px-4 py-4">
            <div className="text-xs font-semibold tracking-wide text-gray-500">Admin</div>
            <div className="mt-1 text-lg font-semibold text-gray-900">ARSO Standards</div>
            <div className="mt-1 text-xs text-gray-500">{roleLabel(role)}</div>
          </div>

          <nav className="px-2 pb-4">
            <ul className="space-y-1">
              {menu.map((item) => {
                const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      className={cn(
                        "flex items-center rounded-xl px-3 py-2 text-sm font-semibold transition-colors duration-150",
                        active ? "bg-slate-800 text-white" : "text-gray-700 hover:bg-gray-50",
                      )}
                    >
                      {item.label}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </nav>
          <div className="px-2 pb-4">
            <THCTreeView className="max-h-[420px] overflow-hidden" fetchMode="admin" />
          </div>
        </aside>

        <div className="flex-1">
          <header className="flex items-center justify-between border-b border-gray-200 bg-white px-6 py-4">
            <div className="min-w-0">
              <h1 className="truncate text-sm font-semibold text-gray-900">
                {menu.find((m) => pathname === m.href || pathname.startsWith(`${m.href}/`))?.label ?? "Dashboard"}
              </h1>
              <div className="mt-1 text-xs text-gray-500">Review, verify, and manage mappings</div>
            </div>

            <div className="flex items-center gap-3">
              <button
                type="button"
                className="relative rounded-xl border border-gray-200 bg-white px-3 py-2 text-gray-700 hover:bg-gray-50"
                aria-label="Notifications"
              >
                <BellIcon />
                {unreadCount > 0 ? (
                  <span className="absolute -right-1 -top-1 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-rose-600 px-1 text-xs font-bold text-white">
                    {unreadCount > 99 ? "99+" : unreadCount}
                  </span>
                ) : null}
              </button>

              <div className="relative">
                <button
                  type="button"
                  onClick={() => setProfileOpen((v) => !v)}
                  className="flex items-center gap-3 rounded-xl border border-gray-200 bg-white px-3 py-2 hover:bg-gray-50"
                  aria-haspopup="menu"
                  aria-expanded={profileOpen}
                >
                  <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-slate-800 text-sm font-semibold text-white">
                    {(profileName[0] ?? "A").toUpperCase()}
                  </div>
                  <div className="hidden text-left sm:block">
                    <div className="text-sm font-semibold text-gray-900">{profileName}</div>
                    <div className="text-[11px] text-gray-500">{roleLabel(role)}</div>
                  </div>
                </button>

                {profileOpen ? (
                  <div
                    role="menu"
                    className="absolute right-0 z-50 mt-2 w-64 rounded-2xl border border-gray-200 bg-white p-2 shadow-lg"
                    onMouseLeave={() => setProfileOpen(false)}
                  >
                    <div className="px-2 py-2">
                      <div className="text-xs font-semibold tracking-wide text-gray-500">Signed in as</div>
                      <div className="mt-1 text-sm font-semibold text-gray-900">{profileName}</div>
                      <div className="mt-1 text-xs text-gray-500 break-all">{adminUser?.email ?? ""}</div>
                    </div>
                    <div className="my-2 h-px bg-gray-100" />
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => void onLogout()}
                      className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-sm font-semibold text-rose-700 hover:bg-rose-50"
                    >
                      <LogoutIcon className="h-5 w-5" />
                      Logout
                    </button>
                  </div>
                ) : null}
              </div>
            </div>
          </header>

          <main className="px-6 py-6">{children}</main>
        </div>
      </div>
    </div>
  );
}

