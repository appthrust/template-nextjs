import { toResponse } from "@appthrust/app-access";
import { requireUser } from "@/lib/app-access";
import { countDemoMessages } from "@/lib/db";

export async function GET() {
  try {
    await requireUser("messages:count");
  } catch (error) {
    return toResponse(error);
  }

  const count = await countDemoMessages();
  return Response.json(
    { count, database: count === null ? "unconfigured" : "ready" },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
