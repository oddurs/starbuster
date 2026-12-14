import { NextResponse } from "next/server";
import { loadLiveCatalog, trimCatalogForClient } from "@/lib/results";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const full = new URL(request.url).searchParams.get("full") === "1";
    const catalog = loadLiveCatalog();
    const payload = full ? catalog : trimCatalogForClient(catalog);
    return NextResponse.json(payload, {
      status: 200,
      headers: {
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to load discoveries";
    return NextResponse.json(
      { error: message },
      {
        status: 500,
        headers: {
          "Cache-Control": "no-store",
        },
      }
    );
  }
}
