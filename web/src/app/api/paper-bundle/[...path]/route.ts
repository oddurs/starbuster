import { NextResponse } from "next/server";
import { resolvePaperBundleAsset } from "@/lib/companion-papers";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ path: string[] }> }
) {
  const { path: segments } = await context.params;
  if (!Array.isArray(segments) || segments.length === 0) {
    return NextResponse.json(
      { error: "Missing paper bundle path." },
      {
        status: 400,
        headers: {
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
        },
      }
    );
  }

  for (const segment of segments) {
    if (
      !segment ||
      segment === "." ||
      segment === ".." ||
      segment.startsWith(".") ||
      segment.includes("/") ||
      segment.includes("\\") ||
      segment.includes("\0")
    ) {
      return NextResponse.json(
        { error: "Invalid paper bundle path segment." },
        {
          status: 400,
          headers: {
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
          },
        }
      );
    }
  }

  const relPath = segments.join("/");
  const asset = resolvePaperBundleAsset(relPath);
  if (!asset.ok) {
    return NextResponse.json(
      { error: asset.error },
      {
        status: asset.status,
        headers: {
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
        },
      }
    );
  }

  const url = new URL(request.url);
  const inline = url.searchParams.get("inline") === "1";

  const headers: Record<string, string> = {
    "Content-Type": asset.contentType,
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": "public, max-age=300",
    ETag: `"${asset.sha256}"`,
    "Content-Disposition": inline
      ? `inline; filename="${asset.filename}"`
      : `attachment; filename="${asset.filename}"`,
  };

  if (asset.isSvg) {
    headers["Content-Security-Policy"] = "sandbox";
  }

  return new NextResponse(new Uint8Array(asset.bytes), {
    status: 200,
    headers,
  });
}
