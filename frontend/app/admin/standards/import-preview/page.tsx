import ImportPreviewClient from "./ImportPreviewClient";
import { requireAdminIdentityOrRedirect } from "../../_lib/auth";

export const dynamic = "force-dynamic";

export default async function ImportPreviewPage({ searchParams }: { searchParams: { tcId?: string } }) {
  await requireAdminIdentityOrRedirect("/admin/standards/import-preview");
  return <ImportPreviewClient tcId={searchParams.tcId ?? ""} />;
}
