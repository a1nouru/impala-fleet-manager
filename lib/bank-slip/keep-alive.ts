// Safari drops a request that stays silent for 60 seconds, and a long slip
// bundle takes longer than that to read. This sends a space every few seconds
// until the result is ready: leading spaces are valid JSON, so the browser can
// still call res.json(). The HTTP status goes out before the outcome is known,
// so the real status travels in the body.
export function keepAliveJson(work: () => Promise<{ status: number; body: object }>, everyMs = 5000): Response {
  const encoder = new TextEncoder();
  let timer: ReturnType<typeof setInterval>;
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let open = true;
      const send = (text: string) => {
        if (!open) return;
        try {
          controller.enqueue(encoder.encode(text));
        } catch {
          open = false; // the browser left
          clearInterval(timer);
        }
      };
      send(" ");
      timer = setInterval(() => send(" "), everyMs);
      const result = await work().catch((error) => {
        console.error("keepAliveJson:", error);
        return { status: 500, body: { error: "Unknown error" } };
      });
      clearInterval(timer);
      send(JSON.stringify({ status: result.status, ...result.body }));
      if (open) controller.close();
    },
    cancel() {
      clearInterval(timer);
    },
  });
  return new Response(stream, {
    // Not application/json: Next.js would gzip that and hold the spaces back
    headers: { "Content-Type": "application/octet-stream", "X-Accel-Buffering": "no" },
  });
}
