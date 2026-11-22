import type { MetadataRoute } from "next";
import {
  getSiteRuntimeMetadataConfig,
  resolveSiteUrl,
} from "@lib/site-metadata";

export default async function robots(): Promise<MetadataRoute.Robots> {
  const siteUrl = resolveSiteUrl();
  const { demoModeEnabled } = await getSiteRuntimeMetadataConfig();

  return {
    rules: [
      {
        userAgent: "*",
        allow: demoModeEnabled ? ["/", "/demo"] : ["/"],
        disallow: [
          ...(demoModeEnabled ? [] : ["/demo"]),
          "/admin",
          "/portal",
          "/settings",
          "/notifications",
          "/api/",
          "/api-proxy/",
        ],
      },
    ],
    sitemap: `${siteUrl}/sitemap.xml`,
  };
}
