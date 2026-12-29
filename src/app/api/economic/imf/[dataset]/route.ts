import { verifyAuth } from "@/lib/auth";
import { apiError } from "@/lib/api-response";

// GET /api/economic/imf/[dataset]: the IMF service this used to read (dataservices.imf.org) no longer resolves. The
// IMF's newer data API has another format and other datasets, so nothing is fetched and nothing is guessed.
export async function GET() {
  try {
    await verifyAuth();
  } catch {
    return apiError("Unauthorized", 401);
  }
  return apiError("IMF data is not available: the service this app read it from has been shut down. DBnomics has IMF series.", 410);
}
