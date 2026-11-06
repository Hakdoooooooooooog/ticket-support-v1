import type { NextConfig } from "next";
import { loadEnvConfig } from "@next/env";
import fs from "node:fs";
import path from "node:path";

function loadMonorepoEnv(): Record<string, string> {
  const candidateRoots = [
    path.resolve(process.cwd(), "../.."),
    path.resolve(process.cwd(), ".."),
    process.cwd(),
  ];

  const monorepoRoot = candidateRoots.find((dir) => fs.existsSync(path.join(dir, ".env"))) || process.cwd();
  const loaded = loadEnvConfig(monorepoRoot);

  const envMap: Record<string, string> = {};
  const combined = { ...loaded.combinedEnv, ...process.env };
  for (const [key, val] of Object.entries(combined)) {
    if (key.startsWith("NEXT_PUBLIC_") && typeof val === "string") {
      envMap[key] = val;
    }
  }
  return envMap;
}

const rootPublicEnv = loadMonorepoEnv();

const nextConfig: NextConfig = {
  output: "standalone",
  /* config options here */
  typescript: {
    ignoreBuildErrors: process.env.NEXT_SKIP_TYPECHECK === "true",
  },
  env: rootPublicEnv,
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
