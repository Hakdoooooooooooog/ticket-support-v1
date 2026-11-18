import type { NextConfig } from "next";
import fs from "node:fs";
import path from "node:path";

function loadMonorepoRootEnv(): Record<string, string> {
  const candidateRoots = [
    path.resolve(process.cwd(), "../.."),
    path.resolve(process.cwd(), ".."),
    process.cwd(),
  ];

  const nodeEnv = process.env.NODE_ENV?.trim();
  const envFileNames = [
    ...(nodeEnv ? [`.env.${nodeEnv}.local`, `.env.${nodeEnv}`] : []),
    ".env.local",
    ".env",
  ];

  const envMap: Record<string, string> = {};

  for (const fileName of envFileNames) {
    for (const dir of candidateRoots) {
      const envFilePath = path.join(dir, fileName);
      if (!fs.existsSync(envFilePath)) {
        continue;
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
        // Explicitly inject into process.env if not already set by host/CI/higher-priority file
        if (process.env[key] === undefined || process.env[key] === "") {
          process.env[key] = val;
        }
      }
    }
  }

  // Always forward NEXT_PUBLIC_* from process.env (covers Docker/Netlify without .env files on disk)
  for (const [key, val] of Object.entries(process.env)) {
    if (key.startsWith("NEXT_PUBLIC_") && val !== undefined) {
      envMap[key] = val;
    }
  }

  return envMap;
}

const rootPublicEnv = loadMonorepoRootEnv();

const nextConfig: NextConfig = {
  output: process.env.NETLIFY === "true" ? undefined : "standalone",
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
