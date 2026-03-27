import THCsClient from "./THCsClient";
import { requireAdminIdentityOrRedirect, requireAdminRoleOrRedirect } from "../_lib/auth";

export const dynamic = "force-dynamic";

export default async function AdminTHCsPage() {
  const identity = await requireAdminIdentityOrRedirect("/admin/thcs");
  requireAdminRoleOrRedirect(identity.role, ["SUPER_ADMIN", "STANDARD_MANAGER"]);
  return <THCsClient adminId={identity.adminId} role={identity.role} />;
}

