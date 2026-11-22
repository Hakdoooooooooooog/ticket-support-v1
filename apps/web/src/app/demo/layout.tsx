import type { Metadata, ResolvingMetadata } from "next";
import type { ReactNode } from "react";
import { buildRouteMetadata } from "@lib/site-metadata";

export async function generateMetadata(
  _props: unknown,
  parent: ResolvingMetadata,
): Promise<Metadata> {
  return buildRouteMetadata({
    title: "Interactive Demo Showcase",
    description:
      "Switch between Customer, Support Agent, and IT Admin personas in one click to test live SLA timelines, ticket triage, and virtual email and webhook sandboxes.",
    pathname: "/demo",
    parent,
  });
}

export default function DemoLayout({ children }: { children: ReactNode }) {
  return children;
}
