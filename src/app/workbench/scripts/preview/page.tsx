import { redirect } from "next/navigation";
import { requireAllowedPageUser } from "@/lib/server-auth";

export const dynamic = "force-dynamic";

export default async function ScriptsPreviewPage() {
  await requireAllowedPageUser();
  redirect("/workbench/scripts");
}
