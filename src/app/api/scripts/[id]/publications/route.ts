import { listPublications, postPublication } from "@/lib/social-publishing/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = listPublications;
export const POST = postPublication;
