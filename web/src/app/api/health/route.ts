import { loadConfig } from "@/lib/config.server";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const { chainId } = await loadConfig();
    return Response.json({ status: "ok", chainId });
  } catch (error) {
    return Response.json({ status: "error", message: (error as Error).message }, { status: 503 });
  }
}
