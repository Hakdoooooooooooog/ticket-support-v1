import type { Metadata, ResolvingMetadata } from "next";
import type { ReactNode } from "react";
import { buildRouteMetadata } from "@lib/site-metadata";

export async function generateMetadata(
  _props: unknown,
  parent: ResolvingMetadata,
): Promise<Metadata> {
  return buildRouteMetadata({
    title: "Notifications Center",
    description:
      "Review real-time ticket updates, SLA alerts, and grouped message notifications.",
    pathname: "/notifications",
    noIndex: true,
    parent,
  });
}

export default function NotificationsLayout({
  children,
}: {
  children: ReactNode;
}) {
  return children;
}
