import jsPDF from "jspdf";
import { supabase } from "@/integrations/supabase/client";
import { uploadPdfToStorage } from "@/lib/pdf";

export async function sendDocumentEmail(params: {
  type: "invoice" | "po";
  number: string;
  recipientEmail?: string | null;
  recipientName?: string | null;
  subject: string;
  pdf: jsPDF;
  filename: string;
  extra?: Record<string, any>;
}) {
  const { data: settings } = await supabase.from("settings").select("email_webhook_url,company_name,company_email").limit(1).single();
  const url = settings?.email_webhook_url;
  const pdfUrl = await uploadPdfToStorage(params.pdf, params.filename);

  const payload = {
    type: params.type,
    document_number: params.number,
    to: params.recipientEmail,
    to_name: params.recipientName,
    from_name: settings?.company_name,
    from_email: settings?.company_email,
    subject: params.subject,
    pdf_url: pdfUrl,
    ...params.extra,
  };

  if (!url) {
    return { ok: true, pdfUrl, skipped: true, reason: "No webhook URL configured" };
  }

  // Our own server adds the n8n key and passes this on. The key never reaches the browser.
  const { data: auth } = await supabase.auth.getSession();
  try {
    const res = await fetch("/api/send-email", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${auth.session?.access_token ?? ""}` },
      body: JSON.stringify(payload),
    });
    const result = await res.json().catch(() => null);
    if (res.ok && result?.success === true) return { ok: true, status: res.status, pdfUrl };
    return { ok: false, status: res.status, error: result?.error || `Money Slate returned ${res.status}`, pdfUrl };
  } catch {
    return { ok: false, error: "No answer. Check that the email did not go out before sending again", pdfUrl };
  }
}
