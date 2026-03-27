"use client";

import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ColumnDef,
  flexRender,
  getCoreRowModel,
  getSortedRowModel,
  SortingState,
  useReactTable,
} from "@tanstack/react-table";
import { useRouter } from "next/navigation";

type AdminRole = "SUPER_ADMIN" | "STANDARD_MANAGER" | "TC_MANAGER";

type AdminUserListItem = {
  id: string;
  email: string;
  firstName: string | null;
  lastName: string | null;
  role: AdminRole;
  contactPhone: string | null;
  isActive: boolean;
  lastLoginAt: string | null;
};

type AdminUsersListResponse = {
  users: AdminUserListItem[];
  total: number;
  page: number;
  limit: number;
};

type AdminUserDetail = {
  id: string;
  email: string;
  role: AdminRole;
  firstName: string | null;
  lastName: string | null;
  contactPhone: string | null;
  isActive: boolean;
  twoFactorEnabled: boolean;
  thcs: Array<{
    thc: { id: string; code: string; name: string; color: string | null };
    assignedAt: Date;
  }>;
};

type AuditTimelineItem = {
  id: string;
  action: string;
  timestamp: string; // ISO
  details: unknown;
};

type AdminUserStatistics = {
  verificationsCompleted: number;
  avgVerificationTime: number | null;
  changeRequestsHandled: number;
  activityTimeline: AuditTimelineItem[];
};

type AdminUserRow = {
  id: string;
  name: string;
  email: string;
  role: AdminRole;
  contactPhone: string | null;
  assignedThcs: Array<AdminUserDetail["thcs"][number]["thc"]>;
  assignedThcsCount: number;
  lastLoginIso: string | null;
  isActive: boolean;
};

function cn(...parts: Array<string | false | null | undefined>) {
  return parts.filter(Boolean).join(" ");
}

function formatIso(iso: string | null): string {
  if (!iso) return "—";
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return iso;
  try {
    return new Intl.DateTimeFormat(undefined, { year: "numeric", month: "short", day: "2-digit", hour: "2-digit", minute: "2-digit" }).format(new Date(t));
  } catch {
    return iso;
  }
}

function formatMs(ms: number | null): string {
  if (ms == null) return "—";
  const s = Math.max(0, Math.round(ms / 1000));
  const m = Math.floor(s / 60);
  const r = s % 60;
  if (m > 0) return `${m}m ${String(r).padStart(2, "0")}s`;
  return `${s}s`;
}

function generateTemporaryPassword(): string {
  // Mirrors the backend's "mixed" strategy but keeps it simple client-side.
  const lower = "abcdefghjkmnpqrstuvwxyz";
  const upper = "ABCDEFGHJKMNPQRSTUVWXYZ";
  const digits = "23456789";
  const symbols = "!@#$%^&*()-_=+[]{};:,.?";
  const pick = (s: string) => s[Math.floor(Math.random() * s.length)]!;

  const required = [pick(lower), pick(upper), pick(digits), pick(symbols)];
  const all = lower + upper + digits + symbols;
  const totalLen = 12;
  const restLen = Math.max(0, totalLen - required.length);
  const rest = Array.from({ length: restLen }, () => pick(all));
  const chars = [...required, ...rest];
  for (let i = chars.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = chars[i]!;
    chars[i] = chars[j]!;
    chars[j] = tmp;
  }
  return chars.join("");
}

function passwordMeetsBackendRequirements(pw: string): boolean {
  return pw.length >= 8 && /[a-z]/.test(pw) && /[A-Z]/.test(pw) && /[0-9]/.test(pw);
}

function useDebouncedValue<T>(value: T, delayMs: number): T {
  const [debounced, setDebounced] = React.useState(value);
  React.useEffect(() => {
    const t = window.setTimeout(() => setDebounced(value), delayMs);
    return () => window.clearTimeout(t);
  }, [value, delayMs]);
  return debounced;
}

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
    credentials: "include",
  });

  if (res.status === 401) {
    const next = encodeURIComponent("/admin/users");
    window.location.assign(`/admin/login?next=${next}`);
    throw new Error("Unauthorized");
  }

  const raw = await res.json().catch(() => null);
  if (!res.ok) {
    const msg = raw && typeof raw === "object" && ("error" in raw || "message" in raw) ? String((raw as any).message ?? (raw as any).error) : `Request failed (${res.status})`;
    const err = new Error(msg) as any;
    err.status = res.status;
    err.payload = raw;
    throw err;
  }

  return raw as T;
}

function Modal({
  open,
  title,
  onClose,
  children,
  footer,
  danger,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
  danger?: boolean;
}) {
  React.useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true" aria-label={title}>
      <div className={cn("w-full max-w-lg overflow-hidden rounded-3xl border bg-white shadow-lg sm:p-0", danger ? "border-red-200" : "border-gray-200")}>
        <div className="flex items-start justify-between gap-3 border-b border-gray-100 bg-white px-6 py-4">
          <div className="min-w-0">
            <div className="text-xs font-semibold tracking-wide text-gray-500">{danger ? "Warning" : "Admin"}</div>
            <h2 className="mt-1 truncate text-lg font-semibold text-gray-900">{title}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl px-2 py-1 text-xs font-semibold text-gray-600 hover:bg-gray-100 hover:text-gray-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400"
            aria-label="Close modal"
          >
            Close
          </button>
        </div>
        <div className="px-6 py-5">{children}</div>
        {footer ? <div className="border-t border-gray-100 px-6 py-4">{footer}</div> : null}
      </div>
    </div>
  );
}

export default function AdminUsersClient({ adminId, initialRole }: { adminId: string; initialRole: AdminRole }) {
  const router = useRouter();
  const queryClient = useQueryClient();

  const [searchDraft, setSearchDraft] = React.useState("");
  const debouncedSearch = useDebouncedValue(searchDraft, 450);

  const [sorting, setSorting] = React.useState<SortingState>([]);
  const [pageIndex, setPageIndex] = React.useState(0);
  const [pageSize, setPageSize] = React.useState(12);

  const [roleFilter, setRoleFilter] = React.useState<AdminRole | "ALL">("ALL");
  const [statusFilter, setStatusFilter] = React.useState<"ALL" | "ACTIVE" | "INACTIVE">("ALL");

  const isActiveFilter = statusFilter === "ALL" ? undefined : statusFilter === "ACTIVE";
  const role = roleFilter === "ALL" ? undefined : roleFilter;

  React.useEffect(() => {
    setPageIndex(0);
  }, [debouncedSearch, roleFilter, statusFilter]);

  const listQueryKey = React.useMemo(
    () => ["adminUsers", "list", { pageIndex, pageSize, debouncedSearch, role, isActiveFilter }] as const,
    [pageIndex, pageSize, debouncedSearch, role, isActiveFilter],
  );

  const listQuery = useQuery<AdminUsersListResponse, Error>({
    queryKey: listQueryKey,
    enabled: initialRole === "SUPER_ADMIN",
    staleTime: 10_000,
    retry: 1,
    queryFn: async () => {
      const qs = new URLSearchParams();
      qs.set("page", String(pageIndex + 1));
      qs.set("limit", String(pageSize));
      if (typeof role !== "undefined") qs.set("role", role);
      if (typeof isActiveFilter !== "undefined") qs.set("isActive", String(isActiveFilter));
      if (debouncedSearch.trim()) qs.set("search", debouncedSearch.trim());

      return fetchJson<AdminUsersListResponse>(`/api/admin/users?${qs.toString()}`, { method: "GET", cache: "no-store" });
    },
  });

  const superAdminActiveCountQuery = useQuery<number, Error>({
    queryKey: ["adminUsers", "superAdmins", "activeCount"],
    enabled: initialRole === "SUPER_ADMIN",
    staleTime: 60_000,
    retry: 1,
    queryFn: async () => {
      // Limit irrelevant; we only need `total`.
      const qs = new URLSearchParams();
      qs.set("page", "1");
      qs.set("limit", "1");
      qs.set("role", "SUPER_ADMIN");
      qs.set("isActive", "true");
      return fetchJson<AdminUsersListResponse>(`/api/admin/users?${qs.toString()}`).then((r) => r.total);
    },
  });

  const rows: AdminUserRow[] = React.useMemo(() => {
    const list = listQuery.data?.users ?? [];
    return list.map((u) => ({
      id: u.id,
      name: `${(u.firstName ?? "").trim()} ${(u.lastName ?? "").trim()}`.trim() || u.email,
      email: u.email,
      role: u.role,
      contactPhone: u.contactPhone ?? null,
      assignedThcs: [],
      assignedThcsCount: 0,
      lastLoginIso: u.lastLoginAt ?? null,
      isActive: u.isActive,
    }));
  }, [listQuery.data]);

  const [addOpen, setAddOpen] = React.useState(false);
  const [addValidationError, setAddValidationError] = React.useState<string | null>(null);
  const [editUserId, setEditUserId] = React.useState<string | null>(null);
  const [detailsUserId, setDetailsUserId] = React.useState<string | null>(null);
  const [deleteUserId, setDeleteUserId] = React.useState<string | null>(null);

  const selectedDetailQuery = useQuery<AdminUserDetail, Error>({
    queryKey: ["adminUserDetail", detailsUserId ?? ""],
    enabled: !!detailsUserId,
    staleTime: 20_000,
    retry: 1,
    queryFn: () => fetchJson<AdminUserDetail>(`/api/admin/users/${encodeURIComponent(detailsUserId!)}`, { method: "GET", cache: "no-store" }),
  });

  const editDetailQuery = useQuery<AdminUserDetail, Error>({
    queryKey: ["adminUserDetail", editUserId ?? ""],
    enabled: !!editUserId,
    staleTime: 20_000,
    retry: 1,
    queryFn: () => fetchJson<AdminUserDetail>(`/api/admin/users/${encodeURIComponent(editUserId!)}`, { method: "GET", cache: "no-store" }),
  });

  const deleteDetailQuery = useQuery<AdminUserDetail, Error>({
    queryKey: ["adminUserDetail", deleteUserId ?? ""],
    enabled: !!deleteUserId,
    staleTime: 20_000,
    retry: 1,
    queryFn: () => fetchJson<AdminUserDetail>(`/api/admin/users/${encodeURIComponent(deleteUserId!)}`, { method: "GET", cache: "no-store" }),
  });

  const selectedDetail = selectedDetailQuery.data ?? null;
  const editDetail = editDetailQuery.data ?? null;
  const deleteDetail = deleteDetailQuery.data ?? null;

  const selectedStatsQuery = useQuery<AdminUserStatistics, Error>({
    queryKey: ["adminUserStats", detailsUserId ?? ""],
    enabled: !!detailsUserId,
    staleTime: 15_000,
    retry: 1,
    queryFn: () =>
      fetchJson<AdminUserStatistics>(`/api/admin/users/${encodeURIComponent(detailsUserId!)}/statistics`, {
        method: "GET",
        cache: "no-store",
      }),
  });

  const columns = React.useMemo<ColumnDef<AdminUserRow>[]>(() => {
    return [
      {
        accessorKey: "name",
        header: "Name",
        enableSorting: true,
        cell: (info) => (
          <button
            type="button"
            onClick={() => setDetailsUserId(info.row.original.id)}
            className="text-left text-sm font-semibold text-slate-800 hover:underline"
          >
            {info.getValue<string>()}
          </button>
        ),
      },
      {
        accessorKey: "email",
        header: "Email",
        enableSorting: true,
        cell: (info) => <span className="text-sm text-gray-700">{info.getValue<string>()}</span>,
      },
      {
        accessorKey: "role",
        header: "Role",
        enableSorting: true,
        cell: (info) => {
          const v = info.getValue<AdminRole>();
          const cls = v === "SUPER_ADMIN" ? "bg-slate-800 text-white" : v === "TC_MANAGER" ? "bg-sky-50 text-sky-900 border-sky-200" : "bg-amber-50 text-amber-900 border-amber-200";
          return <span className={cn("inline-flex items-center rounded-xl border px-2 py-1 text-[11px] font-semibold", cls)}>{v}</span>;
        },
      },
      {
        accessorKey: "contactPhone",
        header: "Contact",
        enableSorting: true,
        cell: (info) => <span className="text-sm text-gray-700">{info.getValue<string | null>() ?? "—"}</span>,
      },
      {
        accessorFn: (r) => r.assignedThcsCount,
        id: "assignedThcsCount",
        header: "Assigned THCs",
        enableSorting: true,
        cell: (info) => {
          const count = info.getValue<number>();
          const row = info.row.original;
          const preview = row.assignedThcs.slice(0, 3).map((t) => t.code).join(", ");
          return (
            <span className="text-sm text-gray-700">
              {count} {count === 1 ? "THC" : "THCs"}
              {preview ? <span className="ml-2 text-[11px] text-gray-500">({preview}{row.assignedThcs.length > 3 ? "…" : ""})</span> : null}
            </span>
          );
        },
      },
      {
        accessorKey: "lastLoginIso",
        header: "Last Login",
        enableSorting: true,
        cell: (info) => <span className="text-sm text-gray-700">{formatIso(info.row.original.lastLoginIso)}</span>,
        sortingFn: (a, b) => {
          const av = a.original.lastLoginIso ? Date.parse(a.original.lastLoginIso) : -Infinity;
          const bv = b.original.lastLoginIso ? Date.parse(b.original.lastLoginIso) : -Infinity;
          return av === bv ? 0 : av > bv ? 1 : -1;
        },
      },
      {
        accessorKey: "isActive",
        header: "Status",
        enableSorting: true,
        cell: (info) => {
          const row = info.row.original;
          const active = row.isActive;
          return (
            <div className="flex flex-col gap-2">
              <div className="flex items-center gap-2">
                <span className={cn("inline-flex items-center rounded-xl border px-2 py-1 text-[11px] font-semibold", active ? "bg-emerald-50 border-emerald-200 text-emerald-900" : "bg-rose-50 border-rose-200 text-rose-900")}>
                  {active ? "Active" : "Inactive"}
                </span>
                {row.id === adminId ? <span className="text-[11px] font-semibold text-gray-500">(You)</span> : null}
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setEditUserId(row.id)}
                  className="rounded-xl border border-gray-200 bg-white px-2 py-1 text-[11px] font-semibold text-gray-700 hover:bg-gray-50"
                >
                  Edit
                </button>
                <button
                  type="button"
                  onClick={() => setDeleteUserId(row.id)}
                  className={cn(
                    "rounded-xl border px-2 py-1 text-[11px] font-semibold",
                    row.id === adminId ? "border-gray-200 bg-white text-gray-400 cursor-not-allowed" : "border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100",
                  )}
                  disabled={row.id === adminId}
                >
                  Delete
                </button>
              </div>
            </div>
          );
        },
      },
    ];
  }, [adminId]);

  const table = useReactTable({
    data: rows,
    columns,
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
  });

  const pageCount = Math.max(1, Math.ceil((listQuery.data?.total ?? 0) / pageSize));

  // ---------------------------------------------------------------------------
  // Add user
  // ---------------------------------------------------------------------------
  const [addForm, setAddForm] = React.useState<{
    firstName: string;
    lastName: string;
    email: string;
    role: AdminRole;
    contactPhone: string;
    autoGeneratePassword: boolean;
    generatedPassword: string;
    sendWelcomeEmail: boolean;
    password: string;
  }>({
    firstName: "",
    lastName: "",
    email: "",
    role: "STANDARD_MANAGER",
    contactPhone: "",
    autoGeneratePassword: true,
    generatedPassword: generateTemporaryPassword(),
    sendWelcomeEmail: true,
    password: "",
  });

  React.useEffect(() => {
    if (!addOpen) return;
    setAddValidationError(null);
    setAddForm((prev) => ({
      ...prev,
      firstName: "",
      lastName: "",
      email: "",
      role: "STANDARD_MANAGER",
      contactPhone: "",
      autoGeneratePassword: true,
      generatedPassword: generateTemporaryPassword(),
      sendWelcomeEmail: true,
      password: "",
    }));
  }, [addOpen]);

  const createUserMutation = useMutation<
    { id: string; email: string; firstName: string | null; lastName: string | null; role: AdminRole },
    Error,
    {
      email: string;
      password: string;
      firstName: string | null;
      lastName: string | null;
      contactPhone: string | null;
      role: AdminRole;
      sendWelcomeEmail: boolean;
      autoGeneratePassword: boolean;
    },
    { previousList?: AdminUsersListResponse; tempId: string }
  >({
    mutationFn: async (vars) => {
      return fetchJson(`/api/admin/users`, {
        method: "POST",
        body: JSON.stringify({
          email: vars.email,
          password: vars.password,
          firstName: vars.firstName,
          lastName: vars.lastName,
          contactPhone: vars.contactPhone,
          role: vars.role,
          // Backend currently always sends "best-effort" welcome emails.
          sendWelcomeEmail: vars.sendWelcomeEmail,
          autoGeneratePassword: vars.autoGeneratePassword,
        }),
      });
    },
    onMutate: async (vars) => {
      const tempId = `temp_${Math.random().toString(16).slice(2)}`;

      // Optimistically patch the current list + the corresponding detail cache
      // (enough for the table to render without waiting for the server).
      await queryClient.cancelQueries({ queryKey: ["adminUsers", "list"], exact: false });

      const previousList = queryClient.getQueryData<AdminUsersListResponse>(listQueryKey);
      if (!previousList) return { tempId, previousList: undefined };

      const matchesRole = role ? vars.role === role : true;
      const matchesStatus = typeof isActiveFilter === "undefined" ? true : isActiveFilter === true; // createUser is active
      const matchesSearch = (() => {
        if (!debouncedSearch.trim()) return true;
        const s = debouncedSearch.trim().toLowerCase();
        return [vars.email, vars.firstName ?? "", vars.lastName ?? "", vars.contactPhone ?? ""].some((x) => x && x.toLowerCase().includes(s));
      })();

      if (matchesRole && matchesStatus && matchesSearch && pageIndex === 0) {
        const nextUsers = [
          {
            id: tempId,
            email: vars.email,
            firstName: vars.firstName,
            lastName: vars.lastName,
            role: vars.role,
            contactPhone: vars.contactPhone ?? null,
            isActive: true,
            lastLoginAt: null,
          },
          ...previousList.users,
        ].slice(0, previousList.limit);

        queryClient.setQueryData<AdminUsersListResponse>(listQueryKey, {
          ...previousList,
          users: nextUsers,
          total: previousList.total + 1,
        });

        queryClient.setQueryData<AdminUserDetail>(["adminUserDetail", tempId], {
          id: tempId,
          email: vars.email,
          role: vars.role,
          firstName: vars.firstName,
          lastName: vars.lastName,
          contactPhone: vars.contactPhone,
          isActive: true,
          twoFactorEnabled: false,
          thcs: [],
        });
      }

      return { previousList, tempId };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.previousList) queryClient.setQueryData(listQueryKey, ctx.previousList);
      if (ctx?.tempId) queryClient.removeQueries({ queryKey: ["adminUserDetail", ctx.tempId], exact: true });
    },
    onSuccess: (created, _vars, ctx) => {
      if (!ctx?.tempId) return;

      // Replace tempId with real id in list/detail caches (best-effort).
      const current = queryClient.getQueryData<AdminUsersListResponse>(listQueryKey);
      if (current) {
        queryClient.setQueryData<AdminUsersListResponse>(listQueryKey, {
          ...current,
          users: current.users.map((u) => (u.id === ctx.tempId ? { ...u, id: created.id, email: created.email, firstName: created.firstName, lastName: created.lastName, role: created.role } : u)),
        });
      }

      queryClient.setQueryData<AdminUserDetail>(["adminUserDetail", created.id], (prev) => {
        // If we already have optimistic detail, merge on top.
        const optimistic = queryClient.getQueryData<AdminUserDetail>(["adminUserDetail", ctx.tempId]);
        if (optimistic) {
          return { ...optimistic, id: created.id, email: created.email, firstName: created.firstName, lastName: created.lastName, role: created.role };
        }
        return {
          id: created.id,
          email: created.email,
          role: created.role,
          firstName: created.firstName,
          lastName: created.lastName,
          contactPhone: null,
          isActive: true,
          twoFactorEnabled: false,
          thcs: [],
        };
      });

      if (ctx.tempId) queryClient.removeQueries({ queryKey: ["adminUserDetail", ctx.tempId], exact: true });
      void queryClient.invalidateQueries({ queryKey: ["adminUsers", "list"], exact: false });
      void queryClient.invalidateQueries({ queryKey: ["adminUserDetail"], exact: false });
    },
  });

  // ---------------------------------------------------------------------------
  // Edit user
  // ---------------------------------------------------------------------------
  const [editForm, setEditForm] = React.useState<{
    firstName: string;
    lastName: string;
    email: string;
    contactPhone: string;
    role: AdminRole;
    isActive: boolean;
  }>({
    firstName: "",
    lastName: "",
    email: "",
    contactPhone: "",
    role: "STANDARD_MANAGER",
    isActive: true,
  });

  React.useEffect(() => {
    if (!editUserId) return;
    const d = editDetailQuery.data;
    if (!d) return;
    setEditForm({
      firstName: d.firstName ?? "",
      lastName: d.lastName ?? "",
      email: d.email,
      contactPhone: d.contactPhone ?? "",
      role: d.role,
      isActive: d.isActive,
    });
  }, [editUserId, editDetailQuery.data]);

  const updateUserMutation = useMutation<
    { id: string; email: string; firstName: string | null; lastName: string | null; role: AdminRole },
    Error,
    { id: string; firstName: string | null; lastName: string | null; contactPhone: string | null; role: AdminRole; isActive: boolean },
    { previousDetail?: AdminUserDetail; previousList?: AdminUsersListResponse }
  >({
    mutationFn: async (vars) => {
      return fetchJson(`/api/admin/users/${encodeURIComponent(vars.id)}`, {
        method: "PUT",
        body: JSON.stringify({
          firstName: vars.firstName,
          lastName: vars.lastName,
          contactPhone: vars.contactPhone,
          role: vars.role,
          isActive: vars.isActive,
        }),
      });
    },
    onMutate: async (vars) => {
      await queryClient.cancelQueries({ queryKey: ["adminUsers", "list"], exact: false });
      await queryClient.cancelQueries({ queryKey: ["adminUserDetail", vars.id], exact: false });

      const previousDetail = queryClient.getQueryData<AdminUserDetail>(["adminUserDetail", vars.id]);
      const previousList = queryClient.getQueryData<AdminUsersListResponse>(listQueryKey);

      if (previousDetail) {
        queryClient.setQueryData<AdminUserDetail>(["adminUserDetail", vars.id], {
          ...previousDetail,
          firstName: vars.firstName,
          lastName: vars.lastName,
          contactPhone: vars.contactPhone,
          role: vars.role,
          isActive: vars.isActive,
          thcs: vars.role === "TC_MANAGER" ? previousDetail.thcs : [],
        });
      }

      if (previousList) {
        queryClient.setQueryData<AdminUsersListResponse>(listQueryKey, {
          ...previousList,
          users: previousList.users.map((u) =>
            u.id === vars.id
              ? { ...u, email: u.email, firstName: vars.firstName, lastName: vars.lastName, role: vars.role }
              : u,
          ),
        });
      }

      return { previousDetail, previousList };
    },
    onError: (_err, vars, ctx) => {
      if (ctx?.previousDetail) queryClient.setQueryData(["adminUserDetail", vars.id], ctx.previousDetail);
      if (ctx?.previousList) queryClient.setQueryData(listQueryKey, ctx.previousList);
    },
    onSuccess: (updated, vars, ctx) => {
      queryClient.setQueryData<AdminUserDetail>(["adminUserDetail", vars.id], (prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          id: updated.id,
          email: updated.email,
          firstName: updated.firstName,
          lastName: updated.lastName,
          role: updated.role,
          isActive: vars.isActive,
          contactPhone: vars.contactPhone,
        };
      });
      void queryClient.invalidateQueries({ queryKey: ["adminUsers", "list"], exact: false });
      void queryClient.invalidateQueries({ queryKey: ["adminUserStats", vars.id], exact: false });
      void queryClient.invalidateQueries({ queryKey: ["adminUserDetail", vars.id], exact: false });
    },
  });

  // ---------------------------------------------------------------------------
  // Reset password
  // ---------------------------------------------------------------------------
  const resetPasswordMutation = useMutation<{ ok: boolean }, Error, { id: string }>({
    mutationFn: async ({ id }) =>
      fetchJson(`/api/admin/users/${encodeURIComponent(id)}/reset-password`, {
        method: "POST",
      }),
  });

  // ---------------------------------------------------------------------------
  // Delete user
  // ---------------------------------------------------------------------------
  const [deleteBusy, setDeleteBusy] = React.useState(false);
  const deleteUserMutation = useMutation<{ ok: boolean }, Error, { id: string; isActive: boolean }>({
    mutationFn: async ({ id }) =>
      fetchJson(`/api/admin/users/${encodeURIComponent(id)}`, {
        method: "DELETE",
      }),
    onMutate: async ({ id, isActive }) => {
      // Optimistically mark as inactive so the table updates immediately.
      await queryClient.cancelQueries({ queryKey: ["adminUsers", "list"], exact: false });
      await queryClient.cancelQueries({ queryKey: ["adminUserDetail", id], exact: false });

      const previousDetail = queryClient.getQueryData<AdminUserDetail>(["adminUserDetail", id]);
      const previousList = queryClient.getQueryData<AdminUsersListResponse>(listQueryKey);

      if (previousDetail) {
        queryClient.setQueryData<AdminUserDetail>(["adminUserDetail", id], {
          ...previousDetail,
          isActive: false,
          thcs: [],
        });
      }

      if (previousList && isActiveFilter === true && previousList.users.length) {
        // If current table is filtered to "active", remove optimistically.
        queryClient.setQueryData<AdminUsersListResponse>(listQueryKey, {
          ...previousList,
          users: previousList.users.filter((u) => u.id !== id),
          total: Math.max(0, previousList.total - 1),
        });
      }

      return { previousDetail, previousList };
    },
    onError: (_err, { id }, ctx: any) => {
      if (ctx?.previousDetail) queryClient.setQueryData(["adminUserDetail", id], ctx.previousDetail);
      if (ctx?.previousList) queryClient.setQueryData(listQueryKey, ctx.previousList);
    },
    onSuccess: (_data, { id }) => {
      void queryClient.invalidateQueries({ queryKey: ["adminUsers", "list"], exact: false });
      void queryClient.invalidateQueries({ queryKey: ["adminUserDetail", id], exact: false });
      void queryClient.invalidateQueries({ queryKey: ["adminUserStats", id], exact: false });
    },
  });

  // ---------------------------------------------------------------------------
  // Remove THC assignment from a TC_MANAGER (SUPER_ADMIN only)
  // ---------------------------------------------------------------------------
  const removeThcMutation = useMutation<{ ok: boolean }, Error, { adminUserId: string; thcId: string }>({
    mutationFn: async ({ adminUserId, thcId }) =>
      fetchJson(`/api/manager/thcs/${encodeURIComponent(thcId)}/managers/${encodeURIComponent(adminUserId)}`, {
        method: "DELETE",
      }),
    onSuccess: (_data, vars) => {
      void queryClient.invalidateQueries({ queryKey: ["adminUserDetail", vars.adminUserId], exact: false });
      void queryClient.invalidateQueries({ queryKey: ["adminUsers", "list"], exact: false });
    },
  });

  if (!listQuery.isSuccess) {
    return (
      <main className="min-h-screen" id="main">
        <div className="mx-auto w-full max-w-7xl px-4 py-10">
          <div className="rounded-3xl border border-gray-200 bg-white p-6 sm:p-8">
            <div className="text-xs font-semibold tracking-wide text-gray-500">Admin</div>
            <h1 className="mt-2 text-2xl font-semibold text-gray-900">User Management</h1>
            <div className="mt-5 flex items-center gap-3 rounded-2xl border border-gray-200 bg-gray-50 px-3 py-3 text-sm text-gray-700">
              <span className="h-4 w-4 animate-spin rounded-full border-2 border-gray-200 border-t-slate-600" aria-hidden />
              Loading users…
            </div>
            {listQuery.error ? <div className="mt-4 text-sm text-red-800">{listQuery.error.message}</div> : null}
          </div>
        </div>
      </main>
    );
  }

  const effectiveRows = rows;

  // ---------------------------------------------------------------------------
  // Add form submit
  // ---------------------------------------------------------------------------
  const onAddSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAddValidationError(null);
    if (!addForm.email.trim()) {
      setAddValidationError("Email is required.");
      return;
    }
    const email = addForm.email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setAddValidationError("Please enter a valid email address.");
      return;
    }

    const password = addForm.autoGeneratePassword ? addForm.generatedPassword : addForm.password;
    if (!passwordMeetsBackendRequirements(password)) {
      setAddValidationError("Password must be at least 8 characters and include upper/lowercase letters and a number.");
      return;
    }

    try {
      await createUserMutation.mutateAsync({
        email,
        password,
        firstName: addForm.firstName.trim() ? addForm.firstName.trim() : null,
        lastName: addForm.lastName.trim() ? addForm.lastName.trim() : null,
        contactPhone: addForm.contactPhone.trim() ? addForm.contactPhone.trim() : null,
        role: addForm.role,
        sendWelcomeEmail: addForm.sendWelcomeEmail,
        autoGeneratePassword: addForm.autoGeneratePassword,
      });
      setAddOpen(false);
    } catch {
      // Error is surfaced by createUserMutation.error.
    }
  };

  // ---------------------------------------------------------------------------
  // Edit form submit
  // ---------------------------------------------------------------------------
  const onEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editUserId || !editDetail) return;
    await updateUserMutation.mutateAsync({
      id: editUserId,
      firstName: editForm.firstName.trim() ? editForm.firstName.trim() : null,
      lastName: editForm.lastName.trim() ? editForm.lastName.trim() : null,
      contactPhone: editForm.contactPhone.trim() ? editForm.contactPhone.trim() : null,
      role: editForm.role,
      isActive: editForm.isActive,
    });
    setEditUserId(null);
  };

  const isDowngradingFromSuper = editDetail ? editDetail.role === "SUPER_ADMIN" && editForm.role !== "SUPER_ADMIN" : false;

  // ---------------------------------------------------------------------------
  // Delete confirmation submit
  // ---------------------------------------------------------------------------
  const onDeleteConfirm = async () => {
    if (!deleteUserId || !deleteDetail) return;
    setDeleteBusy(true);
    try {
      await deleteUserMutation.mutateAsync({ id: deleteUserId, isActive: deleteDetail.isActive });
      setDeleteUserId(null);
    } finally {
      setDeleteBusy(false);
    }
  };

  const activeSuperAdminTotal = superAdminActiveCountQuery.data ?? 0;
  const deleteIsSelf = deleteDetail ? deleteDetail.id === adminId : false;
  const deleteIsLastSuperAdmin = deleteDetail
    ? deleteDetail.role === "SUPER_ADMIN" && deleteDetail.isActive && activeSuperAdminTotal <= 1
    : false;

  return (
    <main className="min-h-screen" id="main">
      <div className="mx-auto w-full max-w-7xl px-4 py-10">
        <div className="rounded-3xl border border-gray-200 bg-white p-6 sm:p-8">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0">
              <div className="text-xs font-semibold tracking-wide text-gray-500">Admin</div>
              <h1 className="mt-2 text-2xl font-semibold text-gray-900">User Management</h1>
              <div className="mt-1 text-sm text-gray-600">Create, edit, review and disable admin users.</div>
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setAddOpen(true)}
                className="rounded-2xl bg-slate-700 px-4 py-3 text-sm font-semibold text-white hover:bg-slate-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400"
              >
                Add User
              </button>
            </div>
          </div>

          <div className="mt-5 grid grid-cols-1 gap-3 lg:grid-cols-12">
            <div className="lg:col-span-5">
              <label className="block text-xs font-semibold text-gray-600" htmlFor="user-search">
                Search
              </label>
              <input
                id="user-search"
                value={searchDraft}
                onChange={(e) => setSearchDraft(e.target.value)}
                placeholder="Name, email, contact…"
                className="mt-1 w-full rounded-2xl border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-900 outline-none focus:ring-2 focus:ring-slate-400"
              />
              <div className="mt-1 text-[11px] text-gray-500">Debounced to reduce load.</div>
            </div>

            <div className="lg:col-span-3">
              <label className="block text-xs font-semibold text-gray-600" htmlFor="role-filter">
                Role
              </label>
              <select
                id="role-filter"
                value={roleFilter}
                onChange={(e) => setRoleFilter(e.target.value as any)}
                className="mt-1 w-full rounded-2xl border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-900 outline-none focus:ring-2 focus:ring-slate-400"
              >
                <option value="ALL">All</option>
                <option value="SUPER_ADMIN">SUPER_ADMIN</option>
                <option value="STANDARD_MANAGER">STANDARD_MANAGER</option>
                <option value="TC_MANAGER">TC_MANAGER</option>
              </select>
            </div>

            <div className="lg:col-span-4">
              <label className="block text-xs font-semibold text-gray-600" htmlFor="status-filter">
                Status
              </label>
              <select
                id="status-filter"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as any)}
                className="mt-1 w-full rounded-2xl border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-900 outline-none focus:ring-2 focus:ring-slate-400"
              >
                <option value="ALL">All</option>
                <option value="ACTIVE">Active</option>
                <option value="INACTIVE">Inactive</option>
              </select>
            </div>
          </div>

          <div className="mt-5 overflow-x-auto rounded-2xl border border-gray-200">
            <table className="min-w-full border-separate border-spacing-0">
              <thead>
                {table.getHeaderGroups().map((hg) => (
                  <tr key={hg.id} className="bg-gray-100">
                    {hg.headers.map((header) => {
                      const canSort = header.column.getCanSort();
                      const sortDir = header.column.getIsSorted();
                      return (
                        <th
                          key={header.id}
                          className="border-b border-gray-200 px-3 py-2 text-left text-[11px] font-semibold uppercase tracking-wide text-gray-500"
                        >
                          <div className={cn("flex items-center gap-2", canSort ? "cursor-pointer select-none" : "")} onClick={canSort ? header.column.getToggleSortingHandler() : undefined}>
                            {header.isPlaceholder ? null : flexRender(header.column.columnDef.header, header.getContext())}
                            {canSort ? (
                              <span className="text-[11px] text-gray-400" aria-hidden>
                                {sortDir === "asc" ? "▲" : sortDir === "desc" ? "▼" : "↕"}
                              </span>
                            ) : null}
                          </div>
                        </th>
                      );
                    })}
                  </tr>
                ))}
              </thead>
              <tbody className="bg-gray-50">
                {effectiveRows.length === 0 ? (
                  <tr>
                    <td colSpan={columns.length} className="px-3 py-6 text-sm text-gray-600">
                      No users found.
                    </td>
                  </tr>
                ) : (
                  effectiveRows.map((_, idx) => {
                    const rowModel = table.getRowModel().rows[idx];
                    if (!rowModel) return null;
                    return (
                      <tr key={rowModel.id} className="border-b border-gray-200 last:border-b-0">
                        {rowModel.getVisibleCells().map((cell) => (
                          <td key={cell.id} className="px-3 py-3 align-top">
                            {flexRender(cell.column.columnDef.cell, cell.getContext())}
                          </td>
                        ))}
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="text-sm text-gray-600">
              Page <span className="font-semibold text-gray-900">{pageIndex + 1}</span> of <span className="font-semibold text-gray-900">{pageCount}</span> • Total{" "}
              <span className="font-semibold text-gray-900">{listQuery.data?.total ?? 0}</span>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                className="rounded-xl border border-gray-200 bg-white px-3 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed"
                onClick={() => setPageIndex((p) => Math.max(0, p - 1))}
                disabled={pageIndex <= 0}
              >
                Prev
              </button>
              <button
                type="button"
                className="rounded-xl border border-gray-200 bg-white px-3 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed"
                onClick={() => setPageIndex((p) => Math.min(pageCount - 1, p + 1))}
                disabled={pageIndex >= pageCount - 1}
              >
                Next
              </button>
              <select
                className="ml-1 rounded-xl border border-gray-200 bg-white px-3 py-2 text-xs font-semibold text-gray-700 outline-none focus:ring-2 focus:ring-slate-400"
                value={pageSize}
                onChange={(e) => {
                  setPageSize(Number(e.target.value));
                  setPageIndex(0);
                }}
              >
                {[8, 12, 20, 25].map((n) => (
                  <option key={n} value={n}>
                    {n} / page
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>
      </div>

      {/* Add User Modal */}
      <Modal
        open={addOpen}
        title="Add User"
        onClose={() => setAddOpen(false)}
        footer={
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-end">
            <button type="button" onClick={() => setAddOpen(false)} className="rounded-xl border border-gray-200 bg-white px-4 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50">
              Cancel
            </button>
            <button
              type="submit"
              form="add-user-form"
              disabled={createUserMutation.isPending}
              className="rounded-xl bg-slate-700 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-600 disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {createUserMutation.isPending ? "Creating…" : "Create"}
            </button>
          </div>
        }
      >
        <form id="add-user-form" onSubmit={onAddSubmit} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-gray-600" htmlFor="add-firstName">
                First Name
              </label>
              <input
                id="add-firstName"
                value={addForm.firstName}
                onChange={(e) => setAddForm((p) => ({ ...p, firstName: e.target.value }))}
                className="mt-1 w-full rounded-2xl border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-900 outline-none focus:ring-2 focus:ring-slate-400"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-600" htmlFor="add-lastName">
                Last Name
              </label>
              <input
                id="add-lastName"
                value={addForm.lastName}
                onChange={(e) => setAddForm((p) => ({ ...p, lastName: e.target.value }))}
                className="mt-1 w-full rounded-2xl border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-900 outline-none focus:ring-2 focus:ring-slate-400"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-gray-600" htmlFor="add-email">
              Email
            </label>
            <input
              id="add-email"
              value={addForm.email}
              onChange={(e) => setAddForm((p) => ({ ...p, email: e.target.value }))}
              placeholder="user@company.com"
              inputMode="email"
              className="mt-1 w-full rounded-2xl border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-900 outline-none focus:ring-2 focus:ring-slate-400"
              required
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-gray-600" htmlFor="add-role">
                Role
              </label>
              <select
                id="add-role"
                value={addForm.role}
                onChange={(e) => setAddForm((p) => ({ ...p, role: e.target.value as AdminRole }))}
                className="mt-1 w-full rounded-2xl border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-900 outline-none focus:ring-2 focus:ring-slate-400"
              >
                <option value="SUPER_ADMIN">SUPER_ADMIN</option>
                <option value="STANDARD_MANAGER">STANDARD_MANAGER</option>
                <option value="TC_MANAGER">TC_MANAGER</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-600" htmlFor="add-contactPhone">
                Contact Phone
              </label>
              <input
                id="add-contactPhone"
                value={addForm.contactPhone}
                onChange={(e) => setAddForm((p) => ({ ...p, contactPhone: e.target.value }))}
                placeholder="+1 555 0100"
                className="mt-1 w-full rounded-2xl border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-900 outline-none focus:ring-2 focus:ring-slate-400"
              />
            </div>
          </div>

          <div className="rounded-2xl border border-gray-200 bg-gray-50 p-4">
            <div className="flex items-center justify-between gap-3">
              <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-gray-700" htmlFor="add-autoPw">
                <input
                  id="add-autoPw"
                  type="checkbox"
                  checked={addForm.autoGeneratePassword}
                  onChange={(e) => setAddForm((p) => ({ ...p, autoGeneratePassword: e.target.checked }))}
                  className="h-4 w-4 accent-slate-600"
                />
                Password auto-generate
              </label>
              <button
                type="button"
                disabled={!addForm.autoGeneratePassword}
                onClick={() => setAddForm((p) => ({ ...p, generatedPassword: generateTemporaryPassword() }))}
                className="rounded-xl border border-gray-200 bg-white px-3 py-1 text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50"
              >
                Regenerate
              </button>
            </div>

            {addForm.autoGeneratePassword ? (
              <div className="mt-3">
                <div className="text-[11px] font-semibold text-gray-600">Generated password</div>
                <div className="mt-1 flex items-center gap-2">
                  <input
                    value={addForm.generatedPassword}
                    readOnly
                    className="w-full rounded-2xl border border-gray-200 bg-white px-3 py-2 text-sm font-mono text-gray-900 outline-none"
                  />
                </div>
                <div className="mt-1 text-[11px] text-gray-500">This will be sent in the welcome/reset email (backend best-effort).</div>
              </div>
            ) : (
              <div className="mt-3">
                <label className="block text-xs font-semibold text-gray-600" htmlFor="add-password">
                  Password
                </label>
                <input
                  id="add-password"
                  value={addForm.password}
                  onChange={(e) => setAddForm((p) => ({ ...p, password: e.target.value }))}
                  type="password"
                  placeholder="Choose a strong password"
                  className="mt-1 w-full rounded-2xl border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 outline-none focus:ring-2 focus:ring-slate-400"
                  required
                />
              </div>
            )}
          </div>

          <div className="flex items-center gap-2">
            <input
              type="checkbox"
              id="add-sendWelcomeEmail"
              checked={addForm.sendWelcomeEmail}
              onChange={(e) => setAddForm((p) => ({ ...p, sendWelcomeEmail: e.target.checked }))}
              className="h-4 w-4 accent-slate-600"
            />
            <label htmlFor="add-sendWelcomeEmail" className="text-xs font-semibold text-gray-700">
              Send welcome email
            </label>
          </div>

          {addValidationError ? (
            <div className="rounded-2xl border border-amber-200 bg-amber-50 px-3 py-3 text-sm text-amber-900" role="alert">
              {addValidationError}
            </div>
          ) : null}

          {createUserMutation.error ? (
            <div className="rounded-2xl border border-red-200 bg-red-50 px-3 py-3 text-sm text-red-800" role="alert">
              {createUserMutation.error.message}
            </div>
          ) : null}
        </form>
      </Modal>

      {/* Edit User Modal */}
      <Modal
        open={!!editUserId}
        title="Edit User"
        onClose={() => setEditUserId(null)}
        footer={
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-end">
            <button type="button" onClick={() => setEditUserId(null)} className="rounded-xl border border-gray-200 bg-white px-4 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50">
              Cancel
            </button>
            <button
              type="submit"
              form="edit-user-form"
              disabled={updateUserMutation.isPending}
              className="rounded-xl bg-slate-700 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-600 disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {updateUserMutation.isPending ? "Saving…" : "Save"}
            </button>
          </div>
        }
      >
        {!editDetail ? (
          <div className="text-sm text-gray-700">Loading user details…</div>
        ) : (
          <form id="edit-user-form" onSubmit={onEditSubmit} className="space-y-4">
            <div className="rounded-2xl border border-gray-200 bg-gray-50 p-4">
              <div className="text-sm font-semibold text-gray-900">{editDetail.email}</div>
              <div className="mt-1 text-xs font-semibold text-gray-500">Role is restricted to SUPER_ADMIN by the backend.</div>
            </div>

            {isDowngradingFromSuper ? (
              <div className="rounded-2xl border border-amber-200 bg-amber-50 px-3 py-3 text-sm text-amber-900" role="alert">
                Warning: you are downgrading this user from <span className="font-semibold">SUPER_ADMIN</span>. Backend prevents demoting/disabling the last active SUPER_ADMIN.
              </div>
            ) : null}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-gray-600" htmlFor="edit-firstName">
                  First Name
                </label>
                <input
                  id="edit-firstName"
                  value={editForm.firstName}
                  onChange={(e) => setEditForm((p) => ({ ...p, firstName: e.target.value }))}
                  className="mt-1 w-full rounded-2xl border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-900 outline-none focus:ring-2 focus:ring-slate-400"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-600" htmlFor="edit-lastName">
                  Last Name
                </label>
                <input
                  id="edit-lastName"
                  value={editForm.lastName}
                  onChange={(e) => setEditForm((p) => ({ ...p, lastName: e.target.value }))}
                  className="mt-1 w-full rounded-2xl border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-900 outline-none focus:ring-2 focus:ring-slate-400"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-600" htmlFor="edit-contactPhone">
                Contact Phone
              </label>
              <input
                id="edit-contactPhone"
                value={editForm.contactPhone}
                onChange={(e) => setEditForm((p) => ({ ...p, contactPhone: e.target.value }))}
                className="mt-1 w-full rounded-2xl border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-900 outline-none focus:ring-2 focus:ring-slate-400"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-gray-600" htmlFor="edit-role">
                  Role
                </label>
                <select
                  id="edit-role"
                  value={editForm.role}
                  onChange={(e) => setEditForm((p) => ({ ...p, role: e.target.value as AdminRole }))}
                  className="mt-1 w-full rounded-2xl border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-900 outline-none focus:ring-2 focus:ring-slate-400"
                >
                  <option value="SUPER_ADMIN">SUPER_ADMIN</option>
                  <option value="STANDARD_MANAGER">STANDARD_MANAGER</option>
                  <option value="TC_MANAGER">TC_MANAGER</option>
                </select>
              </div>

              <div>
                <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-gray-700" htmlFor="edit-isActive">
                  <input
                    id="edit-isActive"
                    type="checkbox"
                    checked={editForm.isActive}
                    onChange={(e) => setEditForm((p) => ({ ...p, isActive: e.target.checked }))}
                    className="h-4 w-4 accent-slate-600"
                  />
                  Active
                </label>
              </div>
            </div>

            <div className="rounded-2xl border border-gray-200 bg-white p-4">
              <div className="text-xs font-semibold tracking-wide text-gray-600">Password</div>
              <div className="mt-2 flex items-center gap-2">
                <button
                  type="button"
                  disabled={resetPasswordMutation.isPending}
                  onClick={() => resetPasswordMutation.mutate({ id: editDetail.id })}
                  className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-60"
                >
                  {resetPasswordMutation.isPending ? "Resetting…" : "Reset password"}
                </button>
                {resetPasswordMutation.error ? <span className="text-xs text-red-800">{resetPasswordMutation.error.message}</span> : null}
              </div>
              <div className="mt-1 text-[11px] text-gray-500">Backend emails a temporary password (best-effort).</div>
            </div>

            {updateUserMutation.error ? (
              <div className="rounded-2xl border border-red-200 bg-red-50 px-3 py-3 text-sm text-red-800" role="alert">
                {updateUserMutation.error.message}
              </div>
            ) : null}
          </form>
        )}
      </Modal>

      {/* User Detail Modal */}
      <Modal
        open={!!detailsUserId}
        title="User Details"
        onClose={() => setDetailsUserId(null)}
        footer={
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setDetailsUserId(null);
                setEditUserId(detailsUserId);
              }}
              disabled={!detailsUserId || !selectedDetail}
              className="rounded-xl border border-gray-200 bg-white px-4 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50"
            >
              Edit
            </button>
          </div>
        }
      >
        {!selectedDetail ? (
          <div className="text-sm text-gray-700">Loading…</div>
        ) : (
          <div className="space-y-5">
            <div className="rounded-2xl border border-gray-200 bg-gray-50 p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-gray-900">{`${(selectedDetail.firstName ?? "").trim()} ${(selectedDetail.lastName ?? "").trim()}`.trim() || selectedDetail.email}</div>
                  <div className="mt-1 text-xs font-semibold text-gray-500 break-all">{selectedDetail.email}</div>
                </div>
                <div className="flex items-center gap-2">
                  <span className={cn("inline-flex items-center rounded-xl border px-2 py-1 text-[11px] font-semibold", selectedDetail.isActive ? "bg-emerald-50 border-emerald-200 text-emerald-900" : "bg-rose-50 border-rose-200 text-rose-900")}>
                    {selectedDetail.isActive ? "Active" : "Inactive"}
                  </span>
                  <span className="inline-flex items-center rounded-xl border border-gray-200 bg-white px-2 py-1 text-[11px] font-semibold text-gray-700">{selectedDetail.role}</span>
                </div>
              </div>
              <div className="mt-3 text-sm text-gray-700">
                <span className="font-semibold">Contact:</span> {selectedDetail.contactPhone ?? "—"}
              </div>
            </div>

            {selectedDetail.role === "TC_MANAGER" ? (
              <div>
                <div className="text-xs font-semibold tracking-wide text-gray-600">Assigned THCs</div>
                <div className="mt-2 space-y-2">
                  {selectedDetail.thcs.length === 0 ? (
                    <div className="rounded-2xl border border-gray-200 bg-white p-4 text-sm text-gray-600">No assigned THCs.</div>
                  ) : (
                    selectedDetail.thcs.map((a) => (
                      <div key={a.thc.id} className="rounded-2xl border border-gray-200 bg-white p-3">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="text-sm font-semibold text-gray-900">
                              {a.thc.code} <span className="text-sm font-semibold text-gray-700">• {a.thc.name}</span>
                            </div>
                            <div className="mt-1 text-[11px] text-gray-500">Assigned at {formatIso(a.assignedAt?.toISOString?.() ? a.assignedAt.toISOString() : String(a.assignedAt))}</div>
                          </div>
                          {initialRole === "SUPER_ADMIN" ? (
                            <button
                              type="button"
                              disabled={removeThcMutation.isPending}
                              onClick={() => removeThcMutation.mutate({ adminUserId: selectedDetail.id, thcId: a.thc.id })}
                              className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-60"
                            >
                              Remove
                            </button>
                          ) : null}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            ) : (
              <div className="rounded-2xl border border-gray-200 bg-white p-4 text-sm text-gray-600">Assigned THCs are available for TC_MANAGER users only.</div>
            )}

            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              <div className="rounded-2xl border border-gray-200 bg-gray-50 p-4">
                <div className="text-xs font-semibold tracking-wide text-gray-600">Verification Stats</div>
                <div className="mt-3 space-y-2 text-sm text-gray-700">
                  <div>
                    <span className="font-semibold">Completed:</span> {selectedStatsQuery.data?.verificationsCompleted ?? "—"}
                  </div>
                  <div>
                    <span className="font-semibold">Avg time:</span> {formatMs(selectedStatsQuery.data?.avgVerificationTime ?? null)}
                  </div>
                  <div>
                    <span className="font-semibold">Change requests handled:</span> {selectedStatsQuery.data?.changeRequestsHandled ?? "—"}
                  </div>
                </div>
              </div>

              <div className="rounded-2xl border border-gray-200 bg-gray-50 p-4">
                <div className="text-xs font-semibold tracking-wide text-gray-600">Recent Activity</div>
                <div className="mt-3 max-h-56 overflow-auto rounded-2xl border border-gray-200 bg-white">
                  {selectedStatsQuery.isLoading ? (
                    <div className="p-4 text-sm text-gray-600">Loading…</div>
                  ) : selectedStatsQuery.error ? (
                    <div className="p-4 text-sm text-red-800">{selectedStatsQuery.error.message}</div>
                  ) : selectedStatsQuery.data?.activityTimeline?.length ? (
                    <ul className="space-y-1 p-3">
                      {selectedStatsQuery.data.activityTimeline.map((t) => (
                        <li key={t.id} className="rounded-xl border border-gray-100 bg-gray-50 p-2">
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-gray-900 break-all">{t.action}</div>
                              {t.details ? (
                                <div className="mt-1 text-[11px] text-gray-500 break-all">{typeof t.details === "string" ? t.details : JSON.stringify(t.details).slice(0, 120)}</div>
                              ) : null}
                            </div>
                            <div className="shrink-0 text-[11px] font-semibold text-gray-500">{formatIso(t.timestamp)}</div>
                          </div>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <div className="p-4 text-sm text-gray-600">No recent activity.</div>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* Delete confirmation */}
      <Modal
        open={!!deleteUserId}
        danger
        title="Delete / Disable User"
        onClose={() => setDeleteUserId(null)}
        footer={
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-end">
            <button type="button" onClick={() => setDeleteUserId(null)} className="rounded-xl border border-gray-200 bg-white px-4 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50">
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void onDeleteConfirm()}
              disabled={deleteBusy || deleteIsSelf || deleteIsLastSuperAdmin || !deleteDetail}
              className={cn(
                "rounded-xl bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-500 disabled:opacity-60 disabled:cursor-not-allowed",
              )}
            >
              {deleteBusy ? "Deleting…" : "Confirm delete"}
            </button>
          </div>
        }
      >
        {!deleteDetail ? (
          <div className="text-sm text-gray-700">Loading…</div>
        ) : (
          <div className="space-y-4">
            <div className="rounded-2xl border border-rose-200 bg-rose-50 px-3 py-3 text-sm text-rose-900" role="alert">
              Deleting disables the user (soft delete) and revokes their session access and THC assignments.
            </div>

            {deleteIsSelf ? (
              <div className="rounded-2xl border border-gray-200 bg-gray-50 px-3 py-3 text-sm text-gray-700">You cannot delete yourself.</div>
            ) : null}
            {deleteIsLastSuperAdmin ? (
              <div className="rounded-2xl border border-amber-200 bg-amber-50 px-3 py-3 text-sm text-amber-900">
                This would delete the last active <span className="font-semibold">SUPER_ADMIN</span>. This is blocked by the backend.
              </div>
            ) : null}

            <div className="rounded-2xl border border-gray-200 bg-white p-4">
              <div className="text-sm font-semibold text-gray-900">{deleteDetail.email}</div>
              <div className="mt-1 text-sm text-gray-700">
                Role: <span className="font-semibold">{deleteDetail.role}</span> • Status: <span className="font-semibold">{deleteDetail.isActive ? "Active" : "Inactive"}</span>
              </div>
            </div>

            {deleteUserMutation.error ? <div className="text-sm text-red-800">{deleteUserMutation.error.message}</div> : null}
          </div>
        )}
      </Modal>
    </main>
  );
}

