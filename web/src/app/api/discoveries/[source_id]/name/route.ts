import { NextResponse } from "next/server";

// Naming stays local to the catalog CLI. The web process must never update the database.
export function PATCH() {
  return NextResponse.json(
    { error: "The catalog is read-only. Set names with the local catalog CLI." },
    { status: 405, headers: { Allow: "OPTIONS", "Cache-Control": "no-store" } }
  );
}
