import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const { mock } = createRequire(import.meta.url)("bun:test");

let rpcResult: { data: string | null; error: Error | null } = { data: null, error: null };
let counterReads = 0;
mock.module("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: async () => rpcResult,
    from: () => { counterReads++; throw new Error("Browser counter fallback must not run"); },
  },
}));

const { getNextDocumentNumber } = await import("../lib/document-number");
const { Route } = await import("../routes/api.send-email");

test("email requests without sign-in are rejected before forwarding", async () => {
  const handler = (Route.options as any).server.handlers.POST;
  const response = await handler({ request: new Request("https://moneyslate.lovable.app/api/send-email", { method: "POST" }) });
  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { success: false, error: "Please sign in again" });
});

test("numbering failures propagate without reading or updating browser counters", async () => {
  const error = new Error("Numbering unavailable");
  rpcResult = { data: null, error };
  await assert.rejects(getNextDocumentNumber("invoice"), (caught) => caught === error);
  assert.equal(counterReads, 0);
});

test("blank document numbers fail instead of manufacturing a number", async () => {
  rpcResult = { data: "   ", error: null };
  await assert.rejects(getNextDocumentNumber("po"), /Unable to assign a document number\./);
  assert.equal(counterReads, 0);
});
