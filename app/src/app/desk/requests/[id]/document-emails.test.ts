// The desk's document emails, end to end through the real server actions with
// an in-memory database and a fake Resend. Uploading a document sends nothing;
// the next message or quote sends one email that lists the documents the
// customer has not yet been emailed about (owner, 8 Dec 2026).

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FakeSupabase } from "@/test/fake-supabase";

const h = vi.hoisted(() => {
  class RedirectSignal extends Error {
    constructor(readonly url: string) {
      super(`redirect to ${url}`);
    }
  }
  return { db: null as unknown as FakeSupabase, pending: [] as (() => unknown)[], RedirectSignal };
});

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new h.RedirectSignal(url);
  },
}));
// Next runs after() callbacks once the response has been sent, and a server
// action's redirect renders the next desk page inside that response. The
// tests hold the callbacks until settle(), so they can look at the database
// the way that page sees it.
vi.mock("next/server", () => ({ after: (fn: () => unknown) => void h.pending.push(fn) }));
vi.mock("@/lib/auth", () => ({
  requireStaff: async () => ({ supabase: h.db, user: { id: "staff-user" }, staff: { name: "Meera", active: true } }),
}));
vi.mock("@/lib/supabase/server", () => ({ createServiceClient: () => h.db, createClient: async () => h.db }));
vi.mock("@/lib/fx", () => ({ loadRates: async () => [] }));

const { FakeSupabase: Db } = await import("@/test/fake-supabase");
const { requestPayment, sendMessage, sendQuote, uploadDocument } = await import("./actions");
const { documentsSinceLastEmail } = await import("@/lib/documents");

const REQ = "req-1";
const FILES = ["hotel.pdf", "flight.pdf", "visa.pdf", "price-on-mmt.png", "old-voucher.pdf"];

interface SentEmail {
  to: string[];
  subject: string;
  text: string;
}

let sent: SentEmail[];
let attempts: number;
let failNext: boolean;
let duringNextSend: (() => void) | null;

beforeEach(() => {
  h.db = new Db();
  h.pending.length = 0;
  sent = [];
  attempts = 0;
  failNext = false;
  duringNextSend = null;
  vi.stubEnv("RESEND_API_KEY", "re_test");
  vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://app.example.test");
  vi.stubGlobal("fetch", async (url: string | URL, init?: RequestInit) => {
    if (String(url) !== "https://api.resend.com/emails") throw new Error(`unexpected fetch to ${String(url)}`);
    attempts += 1;
    const run = duringNextSend;
    duringNextSend = null;
    run?.();
    if (failNext) {
      failNext = false;
      return new Response(JSON.stringify({ message: "Resend is down" }), { status: 500 });
    }
    sent.push(JSON.parse(String(init?.body)) as SentEmail);
    return new Response(JSON.stringify({ id: `email-${sent.length}` }), { status: 200 });
  });

  const customer = { id: "cust-1", name: "Asha Patel", email: "asha@example.com", display_currency: "INR" };
  h.db.seed("customers", { ...customer, phone: null, alert_whatsapp: false, alert_sms: false });
  h.db.seed("quote_requests", {
    id: REQ,
    reference: "UDN-2612-TEST1",
    customer_id: customer.id,
    customers: customer,
    request_type: "package",
    destination: "Dubai",
    nights: 4,
    adults: 2,
    status: "pricing",
    quote_version: 0,
  });
  h.db.seed("quote_lines", { request_id: REQ, type: "hotel", description: "Downtown, 4 nights", sell_price: 60000, position: 1 });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

/** Run a server action the way a desk form does; returns the query of the page it redirects to. */
async function act(action: (fd: FormData) => Promise<unknown>, fields: Record<string, string | File>): Promise<URLSearchParams> {
  const fd = new FormData();
  for (const [key, value] of Object.entries(fields)) fd.append(key, value);
  try {
    await action(fd);
  } catch (e) {
    if (e instanceof h.RedirectSignal) return new URL(e.url, "https://app.example.test").searchParams;
    throw e;
  }
  throw new Error("the action did not redirect");
}

/** Let the work Next defers until after the response (after()) finish. */
async function settle() {
  while (h.pending.length > 0) await h.pending.shift()!();
}

const upload = (type: string, name: string) =>
  act(uploadDocument, { id: REQ, type, file: new File(["%PDF-1.7"], name, { type: name.endsWith(".png") ? "image/png" : "application/pdf" }) });
const message = (text = "Your bookings are confirmed.") => act(sendMessage, { id: REQ, message: text });
const quote = () => act(sendQuote, { id: REQ, valid_until: "2026-12-30", inclusions: "", exclusions: "" });

/** The uploaded files an email lists under "Added to your account". */
const listed = (email: SentEmail | undefined) => {
  if (!email) throw new Error("no such email was sent");
  const at = email.text.indexOf("ADDED TO YOUR ACCOUNT");
  return at === -1 ? [] : FILES.filter((f) => email.text.slice(at).includes(f));
};

describe("desk document emails", () => {
  it("uploading a document sends no email", async () => {
    const page = await upload("voucher", "hotel.pdf");
    await settle();
    expect(attempts).toBe(0);
    expect(page.get("notice")).toContain("No email was sent");
  });

  it("upload, then message: one email, listing the new documents", async () => {
    await upload("voucher", "hotel.pdf");
    await upload("ticket", "flight.pdf");
    const page = await message();
    await settle();
    expect(sent).toHaveLength(1);
    expect(sent[0]?.subject).toContain("A message about your request");
    expect(listed(sent[0])).toEqual(["hotel.pdf", "flight.pdf"]);
    expect(page.get("notice")).toContain("the 2 new documents");
  });

  it("message, then quote: one email, and it does not list them again", async () => {
    await upload("voucher", "hotel.pdf");
    await message();
    await settle();
    await quote();
    await settle();
    expect(sent).toHaveLength(2);
    expect(sent[1]?.subject).toContain("Your quote");
    expect(listed(sent[1])).toEqual([]);
  });

  it("a document added after the message rides along with the quote, alone", async () => {
    await upload("voucher", "hotel.pdf");
    await message();
    await settle();
    await upload("visa", "visa.pdf");
    await quote();
    await settle();
    expect(sent).toHaveLength(2);
    expect(listed(sent[1])).toEqual(["visa.pdf"]);
  });

  it("upload, then quote: the quote lists it, and the next message does not", async () => {
    await upload("voucher", "hotel.pdf");
    await quote();
    await settle();
    await message("Anything else we can help with?");
    await settle();
    expect(sent).toHaveLength(2);
    expect(listed(sent[0])).toEqual(["hotel.pdf"]);
    expect(listed(sent[1])).toEqual([]);
  });

  it("never lists the price screenshot the customer sent", async () => {
    await upload("ota_screenshot", "price-on-mmt.png");
    await message();
    await settle();
    expect(listed(sent[0])).toEqual([]);
  });

  it("a payment email does not count as telling them about documents", async () => {
    await upload("voucher", "hotel.pdf");
    await act(requestPayment, { id: REQ, kind: "advance", method: "upi", amount: "30000", instructions: "UPI ID: udan@bank" });
    await settle();
    await message();
    await settle();
    expect(sent).toHaveLength(2);
    expect(listed(sent[0])).toEqual([]);
    expect(listed(sent[1])).toEqual(["hotel.pdf"]);
  });

  it("documents announced by the retired documents-ready email are not listed again", async () => {
    h.db.seed("documents", { request_id: REQ, type: "voucher", file_name: "old-voucher.pdf", storage_path: `${REQ}/old` });
    h.db.seed("audit_log", {
      action: "notification",
      request_id: REQ,
      detail: { kind: "documents_ready", results: [{ channel: "email", ok: true }] },
    });
    await upload("ticket", "flight.pdf");
    await message();
    await settle();
    expect(listed(sent[0])).toEqual(["flight.pdf"]);
  });

  it("the desk page that loads straight after a message no longer offers the same documents", async () => {
    await upload("voucher", "hotel.pdf");
    await message();
    // The redirect renders the request page before after() work has run.
    expect(await documentsSinceLastEmail(REQ)).toEqual([]);
    await settle();
  });

  it("a document uploaded while the email is going out is listed next time", async () => {
    await upload("voucher", "hotel.pdf");
    duringNextSend = () => h.db.seed("documents", { request_id: REQ, type: "visa", file_name: "visa.pdf", storage_path: `${REQ}/visa` });
    await message();
    await settle();
    await quote();
    await settle();
    expect(listed(sent[0])).toEqual(["hotel.pdf"]);
    expect(listed(sent[1])).toEqual(["visa.pdf"]);
  });

  it("when the email fails, the documents are listed again in the next one", async () => {
    await upload("voucher", "hotel.pdf");
    failNext = true;
    const page = await message();
    await settle();
    expect(page.get("error")).toContain("the email did not go out (Resend is down)");
    expect(page.get("error")).toContain("The new document stays on the list");
    await quote();
    await settle();
    expect(attempts).toBe(2);
    expect(sent).toHaveLength(1);
    expect(listed(sent[0])).toEqual(["hotel.pdf"]);
  });

  it("tells the desk when the quote email did not go out", async () => {
    failNext = true;
    const page = await quote();
    await settle();
    expect(page.get("notice")).toBeNull();
    expect(page.get("error")).toBe("Quote sent (version 1) and in their account, but the email did not go out (Resend is down).");
  });
});
