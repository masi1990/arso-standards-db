import TariffDetailsClient from "./TariffDetailsClient";
import { requireAdminIdentityOrRedirect } from "../../../_lib/auth";

export const dynamic = "force-dynamic";

export default async function AdminTariffDetailsPage({ params }: { params: { id: string } }) {
  const identity = await requireAdminIdentityOrRedirect(`/admin/standards/${params.id}/tariff-details`);
  return <TariffDetailsClient id={params.id} role={identity.role} />;
}

