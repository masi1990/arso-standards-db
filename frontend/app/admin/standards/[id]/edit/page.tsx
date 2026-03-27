import EditStandardClient from "./EditStandardClient";
import { requireAdminIdentityOrRedirect } from "../../../_lib/auth";

export const dynamic = "force-dynamic";

export default async function AdminEditStandardPage({ params }: { params: { id: string } }) {
  const identity = await requireAdminIdentityOrRedirect(`/admin/standards/${params.id}/edit`);
  return <EditStandardClient id={params.id} role={identity.role} />;
}
