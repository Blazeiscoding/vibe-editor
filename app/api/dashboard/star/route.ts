import { auth } from "@/auth";
import { db } from "@/lib/db";
import { rateLimit, rateLimitPresets } from "@/lib/rate-limit";
import { toggleStarSchema, validateRequestBody } from "@/lib/validations";
import { revalidatePath } from "next/cache";
import type { NextRequest } from "next/server";

/**
 * POST /api/dashboard/star - Star or unstar one of the user's playgrounds
 */
export async function POST(request: NextRequest) {
  const rateLimitResult = rateLimit(request, rateLimitPresets.default);
  if (!rateLimitResult.allowed) {
    return rateLimitResult.response;
  }

  try {
    const session = await auth.api.getSession({
      headers: request.headers as unknown as Headers,
    });
    const userId = session?.user?.id;
    if (!userId) {
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    }

    const bodyValidation = await validateRequestBody(request, toggleStarSchema);
    if (!bodyValidation.success) {
      return bodyValidation.response;
    }
    const { playgroundId, isMarked } = bodyValidation.data;

    const playground = await db.playground.findUnique({
      where: { id: playgroundId, userId },
      select: { id: true },
    });
    if (!playground) {
      return Response.json({ error: "Project not found" }, { status: 404 });
    }

    // Idempotent: starring twice or unstarring an unstarred project is not an error
    if (isMarked) {
      await db.starMark.upsert({
        where: { userId_playgroundId: { userId, playgroundId } },
        create: { userId, playgroundId, isMarked: true },
        update: { isMarked: true },
      });
    } else {
      await db.starMark.deleteMany({ where: { userId, playgroundId } });
    }

    revalidatePath("/dashboard");
    return Response.json({ success: true, isMarked });
  } catch (error) {
    console.error("Failed to toggle star:", error);
    return Response.json({ error: "Failed to toggle star" }, { status: 500 });
  }
}
