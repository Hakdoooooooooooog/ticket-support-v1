import { cache } from "react";
import { cacheLife } from "next/cache";
import type { Metadata, ResolvingMetadata } from "next";

export const DEFAULT_SITE_URL = "https://ticketsupport-helpdesk.netlify.app";
export const SITE_NAME = "TicketSupport";
export const DEFAULT_SITE_TITLE =
  "TicketSupport — IT Helpdesk & Service Desk Platform";
export const DEFAULT_SITE_DESCRIPTION =
  "IT helpdesk and customer support platform with live ticket triage, round-robin assignment, visual SLA timelines, self-service article deflection, and real-time team collaboration.";
export const DEMO_SITE_DESCRIPTION =
  "IT helpdesk and customer support platform with live ticket triage, visual SLA timelines, self-service article deflection, and an interactive one-click role sandbox.";

function normalizeOriginUrl(raw?: string): string | null {
  const trimmed = raw?.trim();
  if (!trimmed) return null;
  const withProtocol = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;
  return withProtocol.replace(/\/$/, "");
}

export function resolveSiteUrl(): string {
  const vercelHost =
    process.env.VERCEL_ENV === "preview"
      ? process.env.VERCEL_URL || process.env.VERCEL_PROJECT_PRODUCTION_URL
      : process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL;

  return (
    normalizeOriginUrl(process.env.NEXT_PUBLIC_SITE_URL) ||
    normalizeOriginUrl(vercelHost) ||
    normalizeOriginUrl(process.env.URL) ||
    normalizeOriginUrl(process.env.FRONTEND_URL) ||
    DEFAULT_SITE_URL
  );
}

export function resolveAbsoluteUrl(pathname: string, baseUrl = resolveSiteUrl()): string {
  if (/^https?:\/\//i.test(pathname)) {
    return pathname;
  }
  const normalizedPath = pathname.startsWith("/") ? pathname : `/${pathname}`;
  return `${baseUrl.replace(/\/$/, "")}${normalizedPath}`;
}

export function getSharedOgImages(baseUrl = resolveSiteUrl()) {
  return [
    {
      url: resolveAbsoluteUrl("/og-thumbnail.jpg", baseUrl),
      width: 1016,
      height: 640,
      alt: "TicketSupport IT Service Desk Queue (Light & Dark Mode Preview)",
      type: "image/jpeg",
    },
    {
      url: resolveAbsoluteUrl("/og-dark.jpg", baseUrl),
      width: 1016,
      height: 640,
      alt: "TicketSupport IT Service Desk Queue (Dark Mode)",
      type: "image/jpeg",
    },
    {
      url: resolveAbsoluteUrl("/og-light.jpg", baseUrl),
      width: 1016,
      height: 640,
      alt: "TicketSupport IT Service Desk Queue (Light Mode)",
      type: "image/jpeg",
    },
  ];
}

export const SHARED_OG_IMAGES = getSharedOgImages(DEFAULT_SITE_URL);

function normalizePlainOgImages(
  images: unknown,
  baseUrl: string,
): Array<{
  url: string;
  width?: number;
  height?: number;
  alt?: string;
  type?: string;
}> {
  if (!Array.isArray(images) || images.length === 0) {
    return getSharedOgImages(baseUrl);
  }

  return images.map((item) => {
    if (typeof item === "string") {
      return { url: resolveAbsoluteUrl(item, baseUrl) };
    }
    if (item instanceof URL) {
      return { url: item.toString() };
    }
    if (item && typeof item === "object") {
      const record = item as {
        url?: string | URL;
        width?: number;
        height?: number;
        alt?: string;
        type?: string;
      };
      const rawUrl =
        record.url instanceof URL
          ? record.url.toString()
          : typeof record.url === "string"
            ? resolveAbsoluteUrl(record.url, baseUrl)
            : resolveAbsoluteUrl("/og-thumbnail.jpg", baseUrl);

      return {
        url: rawUrl,
        ...(typeof record.width === "number" ? { width: record.width } : {}),
        ...(typeof record.height === "number" ? { height: record.height } : {}),
        ...(typeof record.alt === "string" ? { alt: record.alt } : {}),
        ...(typeof record.type === "string" ? { type: record.type } : {}),
      };
    }
    return { url: resolveAbsoluteUrl("/og-thumbnail.jpg", baseUrl) };
  });
}

function resolveServerApiBaseUrl(): string | null {
  const candidates = [
    process.env.NEXT_PUBLIC_WS_URL?.trim(),
    process.env.NEXT_PUBLIC_API_URL?.trim(),
  ];
  for (const candidate of candidates) {
    if (candidate && /^https?:\/\//i.test(candidate)) {
      return candidate.replace(/\/$/, "");
    }
  }
  return null;
}

export interface SiteRuntimeMetadataConfig {
  demoModeEnabled: boolean;
  uploadsEnabled: boolean;
  lastModifiedIso: string;
}

/**
 * Memoized & cached runtime metadata fetcher following Next.js 16
 * `generateMetadata` + React `cache()` + `'use cache'` patterns.
 * Returns only plain serializable primitives.
 */
export const getSiteRuntimeMetadataConfig = cache(
  async (): Promise<SiteRuntimeMetadataConfig> => {
    "use cache";
    cacheLife("minutes");

    const lastModifiedIso = new Date().toISOString();
    const fallbackDemo =
      process.env.NEXT_PUBLIC_DEMO_MODE?.trim().toLowerCase() === "true" ||
      process.env.DEMO_MODE?.trim().toLowerCase() === "true";
    const fallbackUploads =
      process.env.NEXT_PUBLIC_UPLOADS_ENABLED?.trim().toLowerCase() === "true";

    const apiBase = resolveServerApiBaseUrl();
    if (!apiBase) {
      return {
        demoModeEnabled: fallbackDemo,
        uploadsEnabled: fallbackUploads,
        lastModifiedIso,
      };
    }

    try {
      const response = await fetch(`${apiBase}/auth/security-config`, {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(2500),
      });
      if (!response.ok) {
        return {
          demoModeEnabled: fallbackDemo,
          uploadsEnabled: fallbackUploads,
          lastModifiedIso,
        };
      }
      const data = (await response.json()) as Partial<SiteRuntimeMetadataConfig>;
      return {
        demoModeEnabled:
          typeof data.demoModeEnabled === "boolean"
            ? data.demoModeEnabled
            : fallbackDemo,
        uploadsEnabled:
          typeof data.uploadsEnabled === "boolean"
            ? data.uploadsEnabled
            : fallbackUploads,
        lastModifiedIso,
      };
    } catch {
      return {
        demoModeEnabled: fallbackDemo,
        uploadsEnabled: fallbackUploads,
        lastModifiedIso,
      };
    }
  },
);

export interface RouteMetadataOptions {
  title: string;
  description: string;
  pathname: string;
  noIndex?: boolean;
  parent: ResolvingMetadata;
}

/**
 * Resolves parent OpenGraph images via `ResolvingMetadata` and returns a
 * 100% plain serializable `Metadata` object (no `URL` class instances).
 */
export async function buildRouteMetadata({
  title,
  description,
  pathname,
  noIndex = false,
  parent,
}: RouteMetadataOptions): Promise<Metadata> {
  const siteUrl = resolveSiteUrl();
  const canonicalUrl = resolveAbsoluteUrl(pathname, siteUrl);
  const resolvedParent = await parent;
  const previousImages = normalizePlainOgImages(
    resolvedParent.openGraph?.images,
    siteUrl,
  );
  const fullTitle = `${title} | ${SITE_NAME}`;

  return {
    title,
    description,
    alternates: {
      canonical: canonicalUrl,
    },
    openGraph: {
      type: "website",
      siteName: SITE_NAME,
      locale: "en_US",
      url: canonicalUrl,
      title: fullTitle,
      description,
      images: previousImages,
    },
    twitter: {
      card: "summary_large_image",
      title: fullTitle,
      description,
      images: [resolveAbsoluteUrl("/og-thumbnail.jpg", siteUrl)],
    },
    ...(noIndex
      ? {
          robots: {
            index: false,
            follow: false,
            googleBot: {
              index: false,
              follow: false,
            },
          },
        }
      : {}),
  };
}
