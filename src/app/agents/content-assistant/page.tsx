import { redirect } from "next/navigation";

export default async function ContentAssistantRedirectPage({
  searchParams,
}: {
  searchParams: Promise<{ thread?: string }>;
}) {
  const params = await searchParams;
  const threadId = params.thread?.trim();
  redirect(threadId ? `/ask-ai?thread=${encodeURIComponent(threadId)}` : "/ask-ai");
}
