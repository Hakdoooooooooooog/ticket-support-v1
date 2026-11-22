import type { Metadata, ResolvingMetadata } from "next";
import type { ReactNode } from "react";
import { buildRouteMetadata } from "@lib/site-metadata";

export async function generateMetadata(
  _props: unknown,
  parent: ResolvingMetadata,
): Promise<Metadata> {
  return buildRouteMetadata({
    title: "IT Service Desk Console",
    description:
      "Triage unassigned tickets, monitor live SLA compliance and agent workloads, manage knowledge base articles, and configure operational settings.",
    pathname: "/admin",
    noIndex: true,
    parent,
  });
}

export default function AdminLayout({ children }: { children: ReactNode }) {
  return children;
}
