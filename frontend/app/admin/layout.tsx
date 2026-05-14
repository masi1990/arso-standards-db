import type { ReactNode } from "react";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { AdminLayoutClient } from "./AdminLayoutClient";
import { extractAdminIdAndRole, pickAdminSessionCookie, validateAdminSessionWithBackend } from "./_lib/auth";

function getPathnameHintFromHeaders(): string {
  const h = headers();
  // `middleware.ts` sets `x-pathname`; keep fallbacks for older proxies.
  return h.get("x-pathname") ?? h.get("x-next-url") ?? h.get("x-invoke-path") ?? "";
}

const PUBLIC_ADMIN_PATHS = ["/admin/login", "/admin/forgot-password", "/admin/reset-password"];

export default async function AdminLayout({ children }: { children: ReactNode }) {
  const pathname = getPathnameHintFromHeaders();
  const sessionToken = pickAdminSessionCookie();

  const isPublic = PUBLIC_ADMIN_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));
  const nextPath = encodeURIComponent(pathname.startsWith("/") ? pathname : "/admin/dashboard");

  if (!sessionToken) {
    if (isPublic || !pathname.startsWith("/admin/")) return <>{children}</>;
    redirect(`/admin/login?next=${nextPath}`);
  }

  const extracted = extractAdminIdAndRole(sessionToken);
  if (!extracted) {
    if (isPublic || !pathname.startsWith("/admin/")) return <>{children}</>;
    redirect(`/admin/login?next=${nextPath}`);
  }

  const isValidSession = await validateAdminSessionWithBackend(sessionToken, extracted.adminId);
  if (!isValidSession) {
    if (isPublic || !pathname.startsWith("/admin/")) return <>{children}</>;
    redirect(`/admin/login?next=${nextPath}`);
  }

  if (pathname === "/admin/login") {
    redirect("/admin/dashboard");
  }

  return <AdminLayoutClient adminId={extracted.adminId} initialRole={extracted.role}>{children}</AdminLayoutClient>;
}

