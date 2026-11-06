import type { NextConfig } from "next";
import fs from "node:fs";
import path from "node:path";

function loadMonorepoRootEnv(): Record<string, string> {
  const candidateRoots = [
    path.resolve(process.cwd(), "../.."),
    path.resolve(process.cwd(), ".."),
    process.cwd(),
  ];

  const monorepoRoot = candidateRoots.find((dir) => fs.existsSync(path.join(dir, ".env"))) || process.cwd();
  const envFilePath = path.join(monorepoRoot, ".env");
  const envMap: Record<string, string> = {};

  if (!fs.existsSync(envFilePath)) {
    return envMap;
  }

  const content = fs.readFileSync(envFilePath, "utf8");
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIdx = line.indexOf("=");
    if (eqIdx === -1) continue;
    const key = line.slice(0, eqIdx).trim();
    if (!key || key === "__proto__" || key === "constructor" || key === "prototype") {
      continue;
    }
    let val = line.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    // Explicitly inject into process.env if not already set by host/CI
    if (process.env[key] === undefined || process.env[key] === "") {
      process.env[key] = val;
    }
    const resolvedVal = process.env[key] || val;
    if (key.startsWith("NEXT_PUBLIC_")) {
      envMap[key] = resolvedVal;
    }
  }

  return envMap;
}

const rootPublicEnv = loadMonorepoRootEnv();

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
