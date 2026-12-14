import { auth } from "@/auth";
import { scanTemplateDirectory } from "@/features/playground/libs/path-to-json";
import { db } from "@/lib/db";
import { rateLimit, rateLimitPresets } from "@/lib/rate-limit";
import { templatePaths } from "@/lib/template";
import { idParamSchema, validateParams } from "@/lib/validations";
import path from "path";
import { NextRequest } from "next/server";
import { createLogger } from "@/lib/logger";

const logger = createLogger("Template");

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const rateLimitResult = rateLimit(request, rateLimitPresets.default);
  if (!rateLimitResult.allowed) {
    return rateLimitResult.response;
  }

  try {
    const session = await auth.api.getSession({
      headers: request.headers as unknown as Headers,
    });
    if (!session?.user?.id) {
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    }

    // Validate route params
    const resolvedParams = await params;
    const paramsValidation = validateParams(resolvedParams, idParamSchema);
    if (!paramsValidation.success) {
      return paramsValidation.response;
    }
    const { id } = paramsValidation.data;

    // Only the owner can load a playground's template
    const playground = await db.playground.findUnique({
      where: { id, userId: session.user.id },
      select: { template: true },
    });

    if (!playground) {
      return Response.json({ error: "Playground not found" }, { status: 404 });
    }

    const templateKey = playground.template as keyof typeof templatePaths;
    const templatePath = templatePaths[templateKey];

    if (!templatePath) {
      return Response.json({ error: "Invalid template" }, { status: 404 });
    }

    // Scan the starter directly into memory. The deployment filesystem is
    // read-only on serverless hosts, so no temp files are written.
    const inputPath = path.join(process.cwd(), templatePath);
    const templateJson = await scanTemplateDirectory(inputPath);

    return Response.json({ success: true, templateJson }, { status: 200 });
  } catch (error) {
    logger.error("Error generating template JSON", { error });
    return Response.json(
      { error: "Failed to generate template" },
      { status: 500 }
    );
  }
}
