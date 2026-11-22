import type { Metadata, ResolvingMetadata } from "next";
import type { ReactNode } from "react";
import { buildRouteMetadata } from "@lib/site-metadata";

export async function generateMetadata(
  _props: unknown,
  parent: ResolvingMetadata,
): Promise<Metadata> {
  return buildRouteMetadata({
    title: "Customer Support Portal",
    description:
      "Submit support tickets, search ranked troubleshooting articles, track live SLA progress, and rate completed resolutions.",
    pathname: "/portal",
    noIndex: true,
    parent,
  });
}

export default function PortalLayout({ children }: { children: ReactNode }) {
  return children;
}
