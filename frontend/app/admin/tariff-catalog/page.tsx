import TariffCatalogClient from "./TariffCatalogClient";
import { requireAdminIdentityOrRedirect, requireAdminRoleOrRedirect } from "../_lib/auth";

export const dynamic = "force-dynamic";

export default async function AdminTariffCatalogPage() {
  const identity = await requireAdminIdentityOrRedirect("/admin/tariff-catalog");
  requireAdminRoleOrRedirect(identity.role, ["SUPER_ADMIN", "STANDARD_MANAGER"]);
  return <TariffCatalogClient role={identity.role} />;
}
