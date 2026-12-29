/**
 * Optional upload of delivered files to public IPFS through Pinata. Works only when PINATA_JWT is set; the
 * token never leaves the server. API: https://docs.pinata.cloud/files/uploading-files
 */
const MAX_BYTES = 10 * 1024 * 1024;

export const dynamic = "force-dynamic";

const fail = (status: number, error: string) => Response.json({ error }, { status });

export async function POST(request: Request) {
  const token = process.env.PINATA_JWT;
  if (!token) return fail(404, "File upload is not enabled on this server.");

  // Browsers always send Origin with a cross-site POST, so other websites cannot use up the upload quota.
  const origin = request.headers.get("origin");
  if (!origin || new URL(origin).host !== request.headers.get("host")) {
    return fail(403, "Uploads are only accepted from this website.");
  }
  if (Number(request.headers.get("content-length") ?? Infinity) > MAX_BYTES + 10_000) {
    return fail(413, "The file is larger than 10 MB. Share a link instead.");
  }

  let file: FormDataEntryValue | null;
  try {
    file = (await request.formData()).get("file");
  } catch {
    return fail(400, "The upload could not be read.");
  }
  if (!(file instanceof File) || file.size === 0) return fail(400, "Choose a file first.");
  if (file.size > MAX_BYTES) return fail(413, "The file is larger than 10 MB. Share a link instead.");

  const body = new FormData();
  body.append("file", file);
  body.append("network", "public");
  try {
    const response = await fetch("https://uploads.pinata.cloud/v3/files", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      body,
      signal: AbortSignal.timeout(60_000),
    });
    const result = (await response.json()) as { data?: { cid?: string } };
    if (!response.ok || !result.data?.cid)
      return fail(502, "IPFS did not accept the file. Share a link instead.");
    return Response.json({ link: `ipfs://${result.data.cid}` });
  } catch {
    return fail(502, "IPFS could not be reached. Try again, or share a link instead.");
  }
}
