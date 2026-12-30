import { expect, it } from "vitest";
import { keepAliveJson } from "./keep-alive";

it("keeps sending while the work runs and still parses as JSON", async () => {
  const res = keepAliveJson(() => new Promise((r) => setTimeout(() => r({ status: 200, body: { slips: [] } }), 60)), 10);
  const text = await res.text();
  expect(text.match(/^ */)![0].length).toBeGreaterThan(3);
  expect(JSON.parse(text)).toEqual({ status: 200, slips: [] });
});

it("carries a failure in the body", async () => {
  const res = keepAliveJson(() => Promise.reject(new Error("boom")));
  expect(await res.json()).toEqual({ status: 500, error: "Unknown error" });
});
