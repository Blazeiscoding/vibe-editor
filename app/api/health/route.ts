import { db } from "@/lib/db";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET() {
  const timestamp = new Date().toISOString();

  try {
    // Ping MongoDB via Prisma's raw command
    await db.$runCommandRaw({ ping: 1 });

    return NextResponse.json(
      {
        status: "ok",
        db: "connected",
        timestamp,
      },
      { status: 200 }
    );
  } catch (error) {
    // Log details server-side only; this endpoint is public
    console.error("Health check: database ping failed", error);

    return NextResponse.json(
      {
        status: "error",
        db: "disconnected",
        timestamp,
      },
      { status: 503 }
    );
  }
}
