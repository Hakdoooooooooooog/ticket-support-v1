import { NextResponse, connection } from "next/server";

/**
 * Frontend Web liveness health probe for Render/Netlify/Docker health checks and CD verification.
 */
export async function GET() {
  await connection();
  const mem = process.memoryUsage();
  return NextResponse.json(
    {
      status: "ok",
      service: "ticketsupport-web",
      uptimeSeconds: Math.floor(process.uptime()),
      rssMb: Math.round((mem.rss / (1024 * 1024)) * 10) / 10,
      timestamp: new Date().toISOString(),
    },
    {
      status: 200,
      headers: {
        "Cache-Control": "no-store",
      },
    },
  );
}
