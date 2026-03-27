import { cookies } from "next/headers";
import { redirect } from "next/navigation";

export type AdminRole = "SUPER_ADMIN" | "STANDARD_MANAGER" | "TC_MANAGER";

export type AdminIdentity = {
  adminId: string;
  role: AdminRole;
  sessionToken: string;
};

function decodeJwtPayload(token: string): unknown {
  const parts = token.split(".");
  if (parts.length < 2) return null;
  try {
    const payload = Buffer.from(parts[1]!, "base64url").toString("utf8");
    return JSON.parse(payload) as unknown;
  } catch {
    return null;
  }
}

export function pickAdminSessionCookie(): string | null {
  const jar = cookies();
  return jar.get("admin_session")?.value ?? jar.get("adminSession")?.value ?? jar.get("arso_admin_session")?.value ?? null;
}

export function extractAdminIdAndRole(token: string): { adminId: string; role: AdminRole } | null {
  const payload = decodeJwtPayload(token);
  if (!payload || typeof payload !== "object") return null;

  const p = payload as Record<string, unknown>;
  const adminId = p.userId ?? p.sub;
  const role = p.role;

  if (typeof adminId !== "string" || !adminId.trim()) return null;
  if (role !== "SUPER_ADMIN" && role !== "STANDARD_MANAGER" && role !== "TC_MANAGER") return null;
  return { adminId, role };
}

export async function validateAdminSessionWithBackend(sessionToken: string, adminId: string): Promise<boolean> {
  const backendBaseUrl = process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8000";
  try {
    const res = await fetch(`${backendBaseUrl}/api/admin/me`, {
      method: "GET",
      headers: { cookie: `admin_session=${sessionToken}` },
      cache: "no-store",
    });
    if (!res.ok) return false;
    const body = (await res.json().catch(() => null)) as { id?: string } | null;
    return Boolean(body?.id && body.id === adminId);
  } catch {
    return false;
  }
}

export async function requireAdminIdentityOrRedirect(nextPath: string): Promise<AdminIdentity> {
  const sessionToken = pickAdminSessionCookie();
  if (!sessionToken) redirect(`/admin/login?next=${encodeURIComponent(nextPath)}`);

  const extracted = extractAdminIdAndRole(sessionToken);
  if (!extracted) redirect(`/admin/login?next=${encodeURIComponent(nextPath)}`);

  const isValidSession = await validateAdminSessionWithBackend(sessionToken, extracted.adminId);
  if (!isValidSession) redirect(`/admin/login?next=${encodeURIComponent(nextPath)}`);

  return { ...extracted, sessionToken };
}

export function requireAdminRoleOrRedirect(role: AdminRole, allowed: AdminRole[]): void {
  if (!allowed.includes(role)) {
    redirect("/admin/dashboard");
  }
}
