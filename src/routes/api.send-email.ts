import { createFileRoute } from "@tanstack/react-router";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

const reply = (body: { success: boolean; error?: string }, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const fail = (error: string, status: number) => reply({ success: false, error }, status);

// Passes an invoice or PO email to n8n. Two locks:
// 1. Only Abu's signed-in account gets through. The settings row opens only for that login.
// 2. The n8n key is added here, on the server, so the browser never sees it.
// There are no cross-site headers on purpose: only Money Slate itself may call this.
export const Route = createFileRoute("/api/send-email")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const token = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim();
        if (!token) return fail("Please sign in again", 401);

        const supabase = createClient<Database>(process.env.SUPABASE_URL!, process.env.SUPABASE_PUBLISHABLE_KEY!, {
          global: { headers: { Authorization: `Bearer ${token}` } },
          auth: { storage: undefined, persistSession: false, autoRefreshToken: false },
        });
        const { data: userData, error: userError } = await supabase.auth.getUser(token);
        if (userError || !userData.user) return fail("Please sign in again", 401);

        const { data: settings, error: settingsError } = await supabase
          .from("settings").select("email_webhook_url").limit(1).maybeSingle();
        if (settingsError) return fail("Could not read Settings", 500);
        if (!settings) return fail("Not allowed", 403);

        const url = settings.email_webhook_url?.trim();
        if (!url) return fail("No email webhook in Settings", 400);
        if (!url.startsWith("https://")) return fail("The email webhook in Settings must start with https://", 400);

        const key = process.env.N8N_EMAIL_KEY?.trim();
        if (!key) return fail("N8N_EMAIL_KEY is not set in Lovable secrets", 500);

        let body: any;
        try { body = await request.json(); } catch { return fail("Invalid request", 400); }
        if (body?.type !== "invoice" && body?.type !== "po") return fail("Invalid document type", 400);
        if (!body.document_number || !body.to || !body.pdf_url) return fail("The number, email address or PDF is missing", 400);

        // Sent once and never retried, so a client cannot get the same email twice.
        let res: Response;
        try {
          res = await fetch(url, {
            method: "POST",
            headers: { "Content-Type": "application/json", "X-MoneySlate-Key": key },
            body: JSON.stringify(body),
          });
        } catch (e) {
          console.error("send-email failed:", e instanceof Error ? e.message : e);
          return fail("No answer from n8n. Check that the email did not go out before sending again", 502);
        }
        if (res.status === 401 || res.status === 403) return fail("n8n refused the key", 502);
        if (!res.ok) return fail(`n8n returned an error (${res.status})`, 502);
        return reply({ success: true });
      },
    },
  },
});
