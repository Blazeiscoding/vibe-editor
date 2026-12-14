"use server";

import { auth } from "@/auth";
import { headers } from "next/headers";

export const currentUser = async () => {
  const session = await auth.api.getSession({
    headers: (await headers()) as unknown as Headers,
  });
  return session?.user;
};
