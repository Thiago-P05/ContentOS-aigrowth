"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireAllowedPageUser } from "@/lib/server-auth";
import { decideTranscriptLink } from "@/lib/transcript-links";

export async function reviewTranscriptLink(form: FormData) {
  const user = await requireAllowedPageUser();
  const id = z.string().uuid().safeParse(form.get("requestId"));
  const decision = form.get("decision");
  if (!id.success || (decision !== "approve" && decision !== "reject")) {
    redirect("/content/links?result=invalid");
  }
  try {
    await decideTranscriptLink(user.id, id.data, decision === "approve");
  } catch {
    redirect("/content/links?result=conflict");
  }
  revalidatePath("/content", "layout");
  redirect("/content/links?result=" + (decision === "approve" ? "approved" : "rejected"));
}
