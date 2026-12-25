import fs from "node:fs";
import path from "node:path";
import { resolveRepoRoot } from "@/lib/documents";
import { isFigurePath } from "@/lib/figures";

export async function GET(
  _request: Request,
  context: { params: Promise<{ path: string[] }> }
) {
  const relPath = (await context.params).path.join("/");
  const file = path.join(resolveRepoRoot(), relPath);
  if (!isFigurePath(relPath) || !fs.existsSync(file)) {
    return new Response("Figure not found", {
      status: 404,
      headers: { "Cache-Control": "no-store" },
    });
  }
  return new Response(fs.readFileSync(file, "utf8"), {
    headers: {
      "Content-Type": "image/svg+xml; charset=utf-8",
      "Cache-Control": "public, max-age=3600",
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
