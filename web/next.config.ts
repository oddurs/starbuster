import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Pages read tracked evidence beside web/ at request time, so the server bundle must include it.
  outputFileTracingRoot: path.join(__dirname, ".."),
  outputFileTracingIncludes: {
    "/**": [
      "../results/**/*",
      "../papers/**/*",
      "../docs/**/*",
      "../starnoodle/**/*.py",
      "../*.{md,cff,toml}",
      "../.zenodo.json",
    ],
  },
  images: {
    unoptimized: true,
  },
};

export default nextConfig;
