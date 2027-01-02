import { supabase } from "@/integrations/supabase/client";

const rpcByKind = {
  invoice: "get_next_invoice_number",
  po: "get_next_po_number",
} as const;

/** The database makes every number. It is plain, such as 1391, and never one already in use. */
export async function getNextDocumentNumber(kind: keyof typeof rpcByKind): Promise<string> {
  const { data, error } = await supabase.rpc(rpcByKind[kind]);
  if (error) throw error;
  if (!data?.trim()) throw new Error("Unable to assign a document number.");
  return data;
}
