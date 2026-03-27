import StandardsListClient from "./StandardsListClient";
import { requireAdminIdentityOrRedirect } from "../_lib/auth";

export const dynamic = "force-dynamic";

export default async function AdminStandardsPage() {
  const identity = await requireAdminIdentityOrRedirect("/admin/standards");
  return <StandardsListClient role={identity.role} />;
}
