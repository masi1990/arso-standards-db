import { headers } from "next/headers";

import { AdminDashboardClient } from "./ui";
import { requireAdminIdentityOrRedirect } from "../_lib/auth";

export const dynamic = "force-dynamic";

export default async function AdminDashboardPage() {
  const h = headers();
  const pathname = h.get("x-pathname") ?? h.get("x-next-url") ?? "/admin/dashboard";
  await requireAdminIdentityOrRedirect(pathname.startsWith("/") ? pathname : "/admin/dashboard");

  return <AdminDashboardClient />;
}

