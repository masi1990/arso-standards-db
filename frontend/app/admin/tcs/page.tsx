import TCsClient from "./TCsClient";
import { requireAdminIdentityOrRedirect, requireAdminRoleOrRedirect } from "../_lib/auth";

export const dynamic = "force-dynamic";

export default async function AdminTCsPage() {
  const identity = await requireAdminIdentityOrRedirect("/admin/tcs");
  requireAdminRoleOrRedirect(identity.role, ["SUPER_ADMIN", "STANDARD_MANAGER"]);
  return <TCsClient role={identity.role} />;
}

