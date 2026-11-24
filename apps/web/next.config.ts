import type { NextConfig } from "next";
import { withSentryConfig } from "@sentry/nextjs/config";
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";

const optionalHttpsUrlSchema = z
  .string()
  .optional()
  .refine(
    (v) => {
      const trimmed = v?.trim();
      if (!trimmed) return true;
      try {
        const parsed = new URL(trimmed);
        return parsed.protocol === "https:";
      } catch {
        return false;
      }
    },
    { message: "Must be a valid https:// URL when set" },
  );

const optionalSampleRateSchema = z
  .string()
  .optional()
  .refine(
    (v) => {
      const trimmed = v?.trim();
      if (!trimmed) return true;
      const rate = Number(trimmed);
      return Number.isFinite(rate) && rate >= 0 && rate <= 1;
    },
    { message: "Must be a number between 0 and 1 when set" },
  );

const frontendEnvSchema = z
  .object({
    NODE_ENV: z.enum(["development", "production"]),
    NEXT_PUBLIC_API_URL: z.string().trim().min(1, "NEXT_PUBLIC_API_URL is required"),
    NEXT_PUBLIC_WS_URL: z.string().trim().optional(),
    NEXT_PUBLIC_DEMO_MODE: z.enum(["true", "false"]).optional(),
    NEXT_PUBLIC_UPLOADS_ENABLED: z.enum(["true", "false"]).optional(),
    NEXT_PUBLIC_SENTRY_DSN: optionalHttpsUrlSchema,
    SENTRY_WEB_DSN: optionalHttpsUrlSchema,
    NEXT_PUBLIC_SENTRY_ENVIRONMENT: z.string().optional(),
    NEXT_PUBLIC_SENTRY_RELEASE: z.string().optional(),
    NEXT_PUBLIC_SENTRY_TRACES_SAMPLE_RATE: optionalSampleRateSchema,
  })
  .superRefine((data, ctx) => {
    const api = data.NEXT_PUBLIC_API_URL.trim();
    const isAbsolute = /^https?:\/\//i.test(api);
    const isRelative = api.startsWith("/");
    if (!isAbsolute && !isRelative) {
      ctx.addIssue({
        code: "custom",
        path: ["NEXT_PUBLIC_API_URL"],
        message: "NEXT_PUBLIC_API_URL must be an http(s):// URL or a / relative proxy path",
      });
    }
    if (isRelative && !data.NEXT_PUBLIC_WS_URL?.trim()) {
      ctx.addIssue({
        code: "custom",
        path: ["NEXT_PUBLIC_WS_URL"],
        message:
          "NEXT_PUBLIC_WS_URL is required when NEXT_PUBLIC_API_URL is a relative proxy path",
      });
    }
  });

function validateFrontendEnv(rawEnv: Record<string, string | undefined>): void {
  const result = frontendEnvSchema.safeParse(rawEnv);
  if (!result.success) {
    const formatted = result.error.issues.map((issue) => {
      const field = issue.path.join(".") || "unknown";
      return `  - ${field}: ${issue.message}`;
    });
    console.error(`
================================================================================
                    FRONTEND ENVIRONMENT VALIDATION FAILED
================================================================================
The following required environment variables are missing or invalid:

${formatted.join("\n")}

Please review your .env file or deployment environment settings.
================================================================================
`);
    throw new Error("Frontend environment validation failed. Review the logs above.");
  }
}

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

// Mirror the API's DEMO_MODE into the client bundle as a first-paint hint when not set explicitly
if (rootPublicEnv.NEXT_PUBLIC_DEMO_MODE === undefined) {
  const backendDemoMode = process.env.DEMO_MODE?.trim().toLowerCase();
  if (backendDemoMode === "true" || backendDemoMode === "false") {
    rootPublicEnv.NEXT_PUBLIC_DEMO_MODE = backendDemoMode;
  }
}

validateFrontendEnv({
  NODE_ENV: process.env.NODE_ENV,
  NEXT_PUBLIC_API_URL: rootPublicEnv.NEXT_PUBLIC_API_URL ?? process.env.NEXT_PUBLIC_API_URL,
  NEXT_PUBLIC_WS_URL: rootPublicEnv.NEXT_PUBLIC_WS_URL ?? process.env.NEXT_PUBLIC_WS_URL,
  NEXT_PUBLIC_DEMO_MODE: rootPublicEnv.NEXT_PUBLIC_DEMO_MODE,
  NEXT_PUBLIC_UPLOADS_ENABLED: rootPublicEnv.NEXT_PUBLIC_UPLOADS_ENABLED,
  NEXT_PUBLIC_SENTRY_DSN:
    rootPublicEnv.NEXT_PUBLIC_SENTRY_DSN ?? process.env.NEXT_PUBLIC_SENTRY_DSN,
  SENTRY_WEB_DSN: process.env.SENTRY_WEB_DSN,
  NEXT_PUBLIC_SENTRY_ENVIRONMENT:
    rootPublicEnv.NEXT_PUBLIC_SENTRY_ENVIRONMENT ??
    process.env.NEXT_PUBLIC_SENTRY_ENVIRONMENT,
  NEXT_PUBLIC_SENTRY_RELEASE:
    rootPublicEnv.NEXT_PUBLIC_SENTRY_RELEASE ?? process.env.NEXT_PUBLIC_SENTRY_RELEASE,
  NEXT_PUBLIC_SENTRY_TRACES_SAMPLE_RATE:
    rootPublicEnv.NEXT_PUBLIC_SENTRY_TRACES_SAMPLE_RATE ??
    process.env.NEXT_PUBLIC_SENTRY_TRACES_SAMPLE_RATE,
});

const nextConfig: NextConfig = {
  poweredByHeader: false,
  output:
    process.env.NETLIFY === "true" || process.env.VERCEL === "1"
      ? undefined
      : "standalone",
  /* config options here */
  typescript: {
    ignoreBuildErrors: process.env.NEXT_SKIP_TYPECHECK === "true",
  },
  env: rootPublicEnv,
  experimental: {
    agentUpgrade: "security",
    optimizePackageImports: ["lucide-react", "framer-motion"],
  },
  async rewrites() {
    if (process.env.NETLIFY === "true") {
      return [];
    }
    const apiUrl = (
      rootPublicEnv.NEXT_PUBLIC_API_URL ??
      process.env.NEXT_PUBLIC_API_URL ??
      ""
    ).trim();
    if (apiUrl !== "/api-proxy" && !apiUrl.startsWith("/api-proxy/")) {
      return [];
    }
    const rawTarget = (
      process.env.API_PROXY_TARGET ??
      rootPublicEnv.NEXT_PUBLIC_WS_URL ??
      process.env.NEXT_PUBLIC_WS_URL ??
      ""
    )
      .trim()
      .replace(/\/+$/, "");
    if (!/^https?:\/\//i.test(rawTarget)) {
      return [];
    }
    return [
      {
        source: "/api-proxy/:path*",
        destination: `${rawTarget}/:path*`,
      },
    ];
  },
  async redirects() {
    return [
      {
        source: "/login",
        destination: "/",
        permanent: false,
      },
      {
        source: "/register",
        destination: "/?tab=register",
        permanent: false,
      },
    ];
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          {
            key: "X-Frame-Options",
            value: "DENY",
          },
          {
            key: "X-Content-Type-Options",
            value: "nosniff",
          },
          {
            key: "Referrer-Policy",
            value: "strict-origin-when-cross-origin",
          },
        ],
      },
    ];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default withSentryConfig(nextConfig, {
  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT_WEB,
  authToken: process.env.SENTRY_AUTH_TOKEN,
  silent: !process.env.CI,
  sourcemaps: {
    disable: !process.env.SENTRY_AUTH_TOKEN,
    deleteSourcemapsAfterUpload: true,
  },
});
