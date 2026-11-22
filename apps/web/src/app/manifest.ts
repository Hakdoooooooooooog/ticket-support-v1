import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "TicketSupport — IT Helpdesk & Service Desk Platform",
    short_name: "TicketSupport",
    description:
      "IT helpdesk and customer support platform with live ticket triage, round-robin assignment, visual SLA timelines, and self-service article deflection.",
    start_url: "/",
    display: "standalone",
    background_color: "#051410",
    theme_color: "#194d3d",
    icons: [
      {
        src: "/icon.svg",
        sizes: "any",
        type: "image/svg+xml",
        purpose: "any",
      },
    ],
  };
}
