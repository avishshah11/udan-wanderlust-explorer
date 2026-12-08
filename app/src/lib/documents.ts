import "server-only";
import type { DocumentType, EmailDocument } from "@udan/core";
import { createServiceClient } from "@/lib/supabase/server";

/**
 * The customer emails that list new documents. Attaching a document never
 * sends an email of its own (owner, 8 Dec 2026: "two mails are sent when a
 * document is attached; that should not happen"): the documents ride along
 * with the next message or quote the desk sends. "documents_ready" is the
 * retired stand-alone email, kept here so documents it already announced
 * are not listed again.
 */
const EMAILS_THAT_LIST_DOCUMENTS = new Set(["desk_message", "quote_ready", "documents_ready"]);

/** Travel documents uploaded since the customer's last email that listed documents, oldest first. */
export async function documentsSinceLastEmail(requestId: string): Promise<EmailDocument[]> {
  const service = createServiceClient();
  const [{ data: sent }, { data: docs }] = await Promise.all([
    service
      .from("audit_log")
      .select("at, detail")
      .eq("request_id", requestId)
      .eq("action", "notification")
      .order("at", { ascending: false })
      .limit(100),
    service
      .from("documents")
      .select("type, file_name, uploaded_at")
      .eq("request_id", requestId)
      .neq("type", "ota_screenshot")
      .order("uploaded_at"),
  ]);
  const last = (sent ?? []).find((row) => {
    const kind = (row.detail as { kind?: unknown } | null)?.kind;
    return typeof kind === "string" && EMAILS_THAT_LIST_DOCUMENTS.has(kind);
  });
  const since = last ? Date.parse(last.at) : Number.NEGATIVE_INFINITY;
  return (docs ?? [])
    .filter((d) => Date.parse(d.uploaded_at) > since)
    .map((d) => ({ type: d.type as DocumentType, fileName: d.file_name }));
}
