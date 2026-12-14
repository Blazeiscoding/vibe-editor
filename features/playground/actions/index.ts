"use server";

import { db } from "@/lib/db";
import { TemplateFolder } from "../libs/path-to-json";
import { revalidatePath } from "next/cache";
import { logger } from "@/lib/logger";
import { verifyPlaygroundOwnership, requireAuth } from "@/lib/auth-helpers";
import { createPlaygroundSchema, type CreatePlaygroundInput } from "@/lib/validations";
import type { Prisma } from "@prisma/client";

export const createPlayground = async (data: CreatePlaygroundInput) => {
  const user = await requireAuth();

  const parsed = createPlaygroundSchema.safeParse(data);
  if (!parsed.success) {
    throw new Error(parsed.error.issues[0]?.message ?? "Invalid playground data");
  }
  const { template, title, description } = parsed.data;

  try {
    const playground = await db.playground.create({
      data: {
        title,
        description,
        template,
        userId: user.id,
      },
    });

    revalidatePath("/dashboard");
    return playground;
  } catch (error) {
    logger.error("Error creating playground", { error });
    throw new Error("Failed to create playground");
  }
};

export const getAllPlaygroundForUser = async () => {
  try {
    const user = await requireAuth();
    const playground = await db.playground.findMany({
      where: {
        userId: user.id,
      },
      include: {
        user: true,
        Starmark: {
          where: {
            userId: user.id,
          },
          select: {
            isMarked: true,
          },
        },
      },
    });

    return playground;
  } catch (error) {
    logger.error("Error fetching playgrounds for user", { error });
    return [];
  }
};

/**
 * Load a playground for the editor. Only the owner can read it.
 * Returns null when the playground doesn't exist or belongs to someone else.
 */
export const getPlaygroundById = async (id: string) => {
  const user = await requireAuth();

  try {
    return await db.playground.findUnique({
      where: { id, userId: user.id },
      select: {
        id: true,
        title: true,
        description: true,
        template: true,
        templateFiles: {
          select: {
            content: true,
          },
        },
      },
    });
  } catch (error) {
    logger.error("Error fetching playground by id", { id, error });
    return null;
  }
};

export const SaveUpdatedCode = async (
  playgroundId: string,
  data: TemplateFolder
) => {
  // Verify user owns the playground before allowing save
  await verifyPlaygroundOwnership(playgroundId);

  if (
    !data ||
    typeof data !== "object" ||
    typeof data.folderName !== "string" ||
    !Array.isArray(data.items)
  ) {
    throw new Error("Invalid template data");
  }

  try {
    // Prisma Json type accepts any JSON-serializable value
    const jsonContent = data as unknown as Prisma.InputJsonValue;

    const updatedPlayground = await db.templateFile.upsert({
      where: {
        playgroundId,
      },
      update: {
        content: jsonContent,
      },
      create: {
        playgroundId,
        content: jsonContent,
      },
    });

    revalidatePath(`/playground/${playgroundId}`);
    return updatedPlayground;
  } catch (error) {
    logger.error("Error saving updated code", { playgroundId, error });
    throw error instanceof Error ? error : new Error("Failed to save code");
  }
};
