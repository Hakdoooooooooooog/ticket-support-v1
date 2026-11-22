import type { Metadata, ResolvingMetadata } from "next";
import type { ReactNode } from "react";
import { buildRouteMetadata } from "@lib/site-metadata";

export async function generateMetadata(
  _props: unknown,
  parent: ResolvingMetadata,
): Promise<Metadata> {
  return buildRouteMetadata({
    title: "Account & Security Settings",
    description:
      "Manage profile security, 6-digit verification codes, email notification preferences, and keyboard shortcuts.",
    pathname: "/settings",
    noIndex: true,
    parent,
  });
}

export default function SettingsLayout({ children }: { children: ReactNode }) {
  return children;
}
