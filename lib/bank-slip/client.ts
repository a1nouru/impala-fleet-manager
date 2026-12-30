import type { SlipExtraction } from "./reading";

// "rejected": the files themselves are the problem, so a better copy is
// needed. Anything else means the reading service is down, which must not
// stop the accountant from logging a deposit.
export class SlipReadError extends Error {
  constructor(message: string, readonly rejected: boolean) {
    super(message);
  }
}

// Uploads the attached slip files to the server-side extraction route, which
// reads them with Claude and returns structured slip data. The browser never
// sees the API key and never post-processes the amounts.
export async function extractSlips(files: File[], signal?: AbortSignal): Promise<SlipExtraction> {
  const formData = new FormData();
  for (const file of files) formData.append("files", file);

  const res = await fetch("/api/slip-extract", { method: "POST", body: formData, signal });
  const body = await res.json().catch(() => null);

  // Once reading has started the real status is in the body (see keep-alive.ts)
  const status: number = res.ok ? body?.status ?? 502 : res.status;
  if (status !== 200) {
    throw new SlipReadError(body?.error || `Slip extraction failed (${status})`, status === 400 || status === 422);
  }
  return { slips: body?.slips ?? [], unreadable: body?.unreadable ?? [] };
}
