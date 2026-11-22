import { describe, it, expect, vi, afterEach } from "vitest";
import type { ResolvingMetadata } from "next";

vi.mock("next/cache", () => ({
  cacheLife: vi.fn(),
}));

import {
  DEFAULT_SITE_DESCRIPTION,
  DEFAULT_SITE_TITLE,
  DEMO_SITE_DESCRIPTION,
  SHARED_OG_IMAGES,
  buildRouteMetadata,
  resolveSiteUrl,
} from "../site-metadata";
import { generateMetadata as generateDemoMetadata } from "../../app/demo/layout";
import { generateMetadata as generateAdminMetadata } from "../../app/admin/layout";
import { generateMetadata as generatePortalMetadata } from "../../app/portal/layout";

describe("Dynamic Metadata Generation (generateMetadata & ResolvingMetadata)", () => {
  const originalEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...originalEnv };
    vi.restoreAllMocks();
  });

  it("resolves canonical site URL without trailing slash", () => {
    process.env.NEXT_PUBLIC_SITE_URL = "https://ticketsupport.example.com/";
    expect(resolveSiteUrl()).toBe("https://ticketsupport.example.com");
  });

  it("resolves Vercel production and preview URLs automatically and honors NEXT_PUBLIC_SITE_URL override", () => {
    delete process.env.NEXT_PUBLIC_SITE_URL;
    delete process.env.URL;
    delete process.env.FRONTEND_URL;

    process.env.VERCEL_ENV = "production";
    process.env.VERCEL_PROJECT_PRODUCTION_URL = "ticketsupport.vercel.app";
    process.env.VERCEL_URL = "ticketsupport-git-main.vercel.app";
    expect(resolveSiteUrl()).toBe("https://ticketsupport.vercel.app");

    process.env.VERCEL_ENV = "preview";
    expect(resolveSiteUrl()).toBe("https://ticketsupport-git-main.vercel.app");

    process.env.NEXT_PUBLIC_SITE_URL = "https://support.custom-domain.com/";
    expect(resolveSiteUrl()).toBe("https://support.custom-domain.com");
  });

  it("inherits parent OpenGraph images via ResolvingMetadata while setting route-specific title, description, and canonical path", async () => {
    const mockParent = Promise.resolve({
      openGraph: {
        images: SHARED_OG_IMAGES,
      },
    }) as unknown as ResolvingMetadata;

    const demoMeta = await generateDemoMetadata({}, mockParent);
    expect(demoMeta.title).toBe("Interactive Demo Showcase");
    expect(demoMeta.alternates?.canonical).toBe(
      "https://ticketsupport-helpdesk.netlify.app/demo",
    );
    expect(demoMeta.openGraph?.title).toBe(
      "Interactive Demo Showcase | TicketSupport",
    );
    expect(demoMeta.openGraph?.images).toEqual(SHARED_OG_IMAGES);
    expect(demoMeta.robots).toBeUndefined();
  });

  it("applies noindex robots directives to protected workspace routes (/admin, /portal)", async () => {
    const mockParent = Promise.resolve({
      openGraph: {
        images: SHARED_OG_IMAGES,
      },
    }) as unknown as ResolvingMetadata;

    const adminMeta = await generateAdminMetadata({}, mockParent);
    const portalMeta = await generatePortalMetadata({}, mockParent);

    expect(adminMeta.title).toBe("IT Service Desk Console");
    expect(adminMeta.robots).toEqual(
      expect.objectContaining({ index: false, follow: false }),
    );
    expect(portalMeta.title).toBe("Customer Support Portal");
    expect(portalMeta.robots).toEqual(
      expect.objectContaining({ index: false, follow: false }),
    );
  });

  it("falls back to SHARED_OG_IMAGES when parent metadata has no openGraph images", async () => {
    const emptyParent = Promise.resolve({}) as unknown as ResolvingMetadata;
    const meta = await buildRouteMetadata({
      title: "Custom View",
      description: DEFAULT_SITE_DESCRIPTION,
      pathname: "/custom",
      parent: emptyParent,
    });

    expect(meta.openGraph?.images).toEqual(SHARED_OG_IMAGES);
    expect(DEFAULT_SITE_TITLE).toContain("TicketSupport");
    expect(DEMO_SITE_DESCRIPTION).toContain("sandbox");
  });
});
