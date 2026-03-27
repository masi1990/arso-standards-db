import VerificationsClient from "./VerificationsClient";
import { requireAdminIdentityOrRedirect, requireAdminRoleOrRedirect } from "../_lib/auth";

export const dynamic = "force-dynamic";

export default async function AdminVerificationsPage() {
  const identity = await requireAdminIdentityOrRedirect("/admin/verifications");
  requireAdminRoleOrRedirect(identity.role, ["STANDARD_MANAGER", "TC_MANAGER"]);
  return <VerificationsClient adminId={identity.adminId} role={identity.role} />;
}
