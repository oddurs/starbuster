import { NextResponse } from "next/server";
import { buildGlobalSearchIndex } from "@/lib/search-index";

export const dynamic = "force-dynamic";

export async function GET(): Promise<NextResponse> {
  try {
    const items = buildGlobalSearchIndex();
    return NextResponse.json(
      { items, count: items.length },
      {
        status: 200,
        headers: {
          "Cache-Control": "public, max-age=60",
          "X-Content-Type-Options": "nosniff",
        },
      }
    );
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to build search index";
    return NextResponse.json(
      { error: message },
      {
        status: 500,
        headers: {
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
        },
      }
    );
  }
}
