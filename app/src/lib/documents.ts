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
const EMAILS_THAT_LIST_DOCUMENTS = ["desk_message", "quote_ready", "documents_ready"];

/** A document the next desk email will list; `id` goes in that email's audit row. */
export interface NewDocument extends EmailDocument {
  id: string;
}

interface NotificationRow {
  at: string;
  detail: unknown;
}

interface DocumentRow {
  id: string;
  type: string;
  file_name: string;
  uploaded_at: string;
}

/**
 * The documents the customer has not been emailed about yet, oldest first.
 * Only emails that went out count. An email's audit row names the documents
 * it listed (detail.documents), and covers exactly those: a document uploaded
 * while that email was being sent is still new. Rows written before the ids
 * were recorded cover everything uploaded before them. The price screenshot
 * the customer sent is theirs, so it is never listed.
 */
export function documentsNotYetEmailed(docs: readonly DocumentRow[], notifications: readonly NotificationRow[]): NewDocument[] {
  const listed = new Set<string>();
  let coveredUntil = Number.NEGATIVE_INFINITY;
  for (const row of notifications) {
    const detail = (row.detail ?? {}) as { kind?: unknown; results?: unknown; documents?: unknown };
    if (typeof detail.kind !== "string" || !EMAILS_THAT_LIST_DOCUMENTS.includes(detail.kind)) continue;
    const results = Array.isArray(detail.results) ? (detail.results as { channel?: unknown; ok?: unknown }[]) : [];
    if (!results.some((r) => r?.channel === "email" && r.ok === true)) continue;
    if (Array.isArray(detail.documents)) {
      for (const id of detail.documents) if (typeof id === "string") listed.add(id);
    } else {
      coveredUntil = Math.max(coveredUntil, Date.parse(row.at));
    }
  }
  return docs
    .filter((d) => d.type !== "ota_screenshot" && !listed.has(d.id) && !(Date.parse(d.uploaded_at) <= coveredUntil))
    .sort((a, b) => Date.parse(a.uploaded_at) - Date.parse(b.uploaded_at))
    .map((d) => ({ id: d.id, type: d.type as DocumentType, fileName: d.file_name }));
}

/** Travel documents the customer has not been emailed about yet, oldest first. */
export async function documentsSinceLastEmail(requestId: string): Promise<NewDocument[]> {
  const service = createServiceClient();
  const [{ data: sent }, { data: docs }] = await Promise.all([
    service
      .from("audit_log")
      .select("at, detail")
      .eq("request_id", requestId)
      .eq("action", "notification")
      .in("detail->>kind", EMAILS_THAT_LIST_DOCUMENTS),
    service.from("documents").select("id, type, file_name, uploaded_at").eq("request_id", requestId).order("uploaded_at"),
  ]);
  return documentsNotYetEmailed(docs ?? [], sent ?? []);
}

/** The audit detail an email that listed these documents records. */
export const listedDocuments = (documents: readonly NewDocument[]) => ({ documents: documents.map((d) => d.id) });
