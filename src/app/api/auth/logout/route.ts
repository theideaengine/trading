import { deleteSession } from "@/lib/auth";
import { apiSuccess, apiError } from "@/lib/api-response";

export async function POST() {
  try {
    await deleteSession();
    return apiSuccess({ message: "Logged out" });
  } catch {
    return apiError("Logout failed", 500);
  }
}
