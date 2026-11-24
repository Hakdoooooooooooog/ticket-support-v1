import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import Script from "next/script";
import { Plus_Jakarta_Sans, JetBrains_Mono } from "next/font/google";
import { Analytics } from "@vercel/analytics/next";
import { SpeedInsights } from "@vercel/speed-insights/next";
import "./globals.css";
import { Providers } from "@app/providers";
import {
  DEFAULT_SITE_DESCRIPTION,
  DEFAULT_SITE_TITLE,
  DEMO_SITE_DESCRIPTION,
  SITE_NAME,
  getSharedOgImages,
  getSiteRuntimeMetadataConfig,
  resolveAbsoluteUrl,
  resolveSiteUrl,
} from "@lib/site-metadata";
import { ReactNode } from "react";

const plusJakartaSans = Plus_Jakarta_Sans({
  variable: "--font-jakarta-sans",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  variable: "--font-jetbrains-mono",
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  display: "swap",
});

export const viewport: Viewport = {
  colorScheme: "light dark",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f3f8f6" },
    { media: "(prefers-color-scheme: dark)", color: "#051410" },
  ],
};

export async function generateMetadata(): Promise<Metadata> {
  const siteUrl = resolveSiteUrl();
  const canonicalRoot = resolveAbsoluteUrl("/", siteUrl);
  const { demoModeEnabled } = await getSiteRuntimeMetadataConfig();
  const siteDescription = demoModeEnabled
    ? DEMO_SITE_DESCRIPTION
    : DEFAULT_SITE_DESCRIPTION;

  return {
    title: {
      default: DEFAULT_SITE_TITLE,
      template: `%s | ${SITE_NAME}`,
    },
    description: siteDescription,
    applicationName: SITE_NAME,
    category: "technology",
    keywords: [
      "IT helpdesk",
      "service desk",
      "ticket management",
      "SLA tracking",
      "customer support portal",
      "incident triage",
      "knowledge base deflection",
      ...(demoModeEnabled ? ["interactive helpdesk demo"] : []),
    ],
    alternates: {
      canonical: canonicalRoot,
    },
    openGraph: {
      type: "website",
      siteName: SITE_NAME,
      locale: "en_US",
      url: canonicalRoot,
      title: DEFAULT_SITE_TITLE,
      description: siteDescription,
      images: getSharedOgImages(siteUrl),
    },
    twitter: {
      card: "summary_large_image",
      title: DEFAULT_SITE_TITLE,
      description: siteDescription,
      images: [resolveAbsoluteUrl("/og-thumbnail.png", siteUrl)],
    },
    robots: {
      index: true,
      follow: true,
      googleBot: {
        index: true,
        follow: true,
        "max-image-preview": "large",
        "max-snippet": -1,
        "max-video-preview": -1,
      },
    },
  };
}

export default async function RootLayout({ children }: { children: ReactNode }) {
  const isVercelDeployment = process.env.VERCEL === "1";
  const nonce = (await headers()).get("x-nonce") ?? undefined;

  return (
    <html
      lang="en"
      className={`${plusJakartaSans.variable} ${jetbrainsMono.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <body className="min-h-full flex flex-col bg-spruce-50 text-spruce-950 dark:bg-spruce-950 dark:text-spruce-50 transition-colors duration-200">
        <Script id="ts-theme-init" strategy="beforeInteractive" nonce={nonce}>
          {`
            (function () {
              try {
                var stored = localStorage.getItem('ts_theme');
                var mql = window.matchMedia('(prefers-color-scheme: dark)');
                var isDark = stored === 'dark' || ((!stored || stored === 'system') && mql.matches);
                var root = document.documentElement;
                if (isDark) {
                  root.classList.add('dark');
                  root.classList.remove('light');
                } else {
                  root.classList.remove('dark');
                  root.classList.add('light');
                }
              } catch (err) {}
            })();
          `}
        </Script>
        <Providers>{children}</Providers>
        {isVercelDeployment ? (
          <>
            <Analytics />
            <SpeedInsights />
          </>
        ) : null}
      </body>
    </html>
  );
}
