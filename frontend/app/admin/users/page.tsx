import AdminUsersClient from "./AdminUsersClient";
import { requireAdminIdentityOrRedirect, requireAdminRoleOrRedirect } from "../_lib/auth";

export const dynamic = "force-dynamic";

export default async function AdminUsersPage() {
  const identity = await requireAdminIdentityOrRedirect("/admin/users");
  requireAdminRoleOrRedirect(identity.role, ["SUPER_ADMIN"]);
  return <AdminUsersClient adminId={identity.adminId} initialRole={identity.role} />;
}

