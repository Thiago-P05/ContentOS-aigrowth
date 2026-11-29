import { NextResponse } from "next/server";
import { canonicalUrl } from "@/lib/app-origin";

export async function POST(request: Request) {
  return NextResponse.redirect(canonicalUrl(request, "/login"));
}
