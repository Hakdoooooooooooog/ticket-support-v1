import type { MetadataRoute } from "next";
import {
  getSiteRuntimeMetadataConfig,
  resolveSiteUrl,
} from "@lib/site-metadata";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const siteUrl = resolveSiteUrl();
  const { demoModeEnabled, lastModifiedIso } =
    await getSiteRuntimeMetadataConfig();

  return [
    {
      url: `${siteUrl}/`,
      lastModified: lastModifiedIso,
      changeFrequency: "weekly",
      priority: 1,
    },
    ...(demoModeEnabled
      ? [
          {
            url: `${siteUrl}/demo`,
            lastModified: lastModifiedIso,
            changeFrequency: "weekly" as const,
            priority: 0.9,
          },
        ]
      : []),
  ];
}
