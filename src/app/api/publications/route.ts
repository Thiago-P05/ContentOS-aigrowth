import { listStandalonePublications, postStandalonePublication } from "@/lib/social-publishing/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = listStandalonePublications;
export const POST = postStandalonePublication;
