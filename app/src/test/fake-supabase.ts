// A small in-memory stand-in for the Supabase client, for tests that run the
// desk's server actions end to end. It covers only the query shapes those
// actions use: select (with "*" or a column list; embedded relations come from
// whatever is stored on the row), eq / neq / in (including "detail->>kind"
// JSON paths), order, limit, single, maybeSingle, insert, update, a few RPCs
// and storage uploads. Each insert gets the next tick of a fake clock, so
// "uploaded_at" and audit "at" values are strictly ordered.

type Row = Record<string, unknown>;
type Filter = (row: Row) => boolean;

const pick = (row: Row, column: string): unknown => {
  const [base = column, key] = column.split("->>");
  const value = row[base];
  if (key === undefined) return value;
  const nested = value && typeof value === "object" ? (value as Row)[key] : undefined;
  return nested === undefined || nested === null ? null : String(nested);
};

export class FakeSupabase {
  readonly tables: Record<string, Row[]> = {};
  private clock = Date.parse("2026-12-16T05:00:00.000Z");
  private ids = 0;

  /** The next tick of the fake clock, as Postgres would stamp now(). */
  now(): string {
    this.clock += 1000;
    return new Date(this.clock).toISOString();
  }

  rows(table: string): Row[] {
    return (this.tables[table] ??= []);
  }

  seed(table: string, row: Row): Row {
    const full = this.withDefaults(table, row);
    this.rows(table).push(full);
    return full;
  }

  private withDefaults(table: string, row: Row): Row {
    const id = row.id ?? (table === "audit_log" ? ++this.ids : `${table}-${++this.ids}`);
    const stamp = table === "documents" ? "uploaded_at" : table === "audit_log" ? "at" : table === "request_messages" ? "created_at" : null;
    return { ...(stamp && row[stamp] === undefined ? { [stamp]: this.now() } : {}), ...row, id };
  }

  from(table: string) {
    return new Query(this, table);
  }

  async rpc(name: string, args: Row): Promise<{ data: unknown; error: { message: string } | null }> {
    if (name === "create_sign_in_link") return { data: "test-token", error: null };
    if (name === "send_quote") {
      const req = this.rows("quote_requests").find((r) => r.id === args.p_request_id);
      if (!req) return { data: null, error: { message: "request not found" } };
      const lines = this.rows("quote_lines").filter((l) => l.request_id === req.id);
      req.quote_version = Number(req.quote_version ?? 0) + 1;
      req.valid_until = args.p_valid_until;
      req.inclusions = args.p_inclusions || null;
      req.exclusions = args.p_exclusions || null;
      req.total_sell_inr = lines.reduce((sum, l) => sum + Number(l.sell_price), 0);
      req.status = "sent";
      return { data: { quote_version: req.quote_version }, error: null };
    }
    return { data: null, error: { message: `rpc ${name} is not faked` } };
  }

  readonly storage = {
    from: () => ({ upload: async () => ({ data: {}, error: null }) }),
  };
}

class Query implements PromiseLike<{ data: unknown; error: null; count?: number }> {
  private filters: Filter[] = [];
  private sorts: { column: string; ascending: boolean }[] = [];
  private max: number | null = null;
  private mode: "select" | "insert" | "update" = "select";
  private payload: Row[] = [];
  private patch: Row = {};
  private one: "single" | "maybe" | null = null;
  private countOnly = false;

  constructor(
    private readonly db: FakeSupabase,
    private readonly table: string,
  ) {}

  select(_columns?: string, options?: { count?: string; head?: boolean }) {
    if (options?.head) this.countOnly = true;
    return this;
  }
  insert(rows: Row | Row[]) {
    this.mode = "insert";
    this.payload = Array.isArray(rows) ? rows : [rows];
    return this;
  }
  update(patch: Row) {
    this.mode = "update";
    this.patch = patch;
    return this;
  }
  eq(column: string, value: unknown) {
    this.filters.push((r) => pick(r, column) === value);
    return this;
  }
  neq(column: string, value: unknown) {
    this.filters.push((r) => pick(r, column) !== value);
    return this;
  }
  in(column: string, values: readonly unknown[]) {
    this.filters.push((r) => values.includes(pick(r, column)));
    return this;
  }
  order(column: string, options?: { ascending?: boolean }) {
    this.sorts.push({ column, ascending: options?.ascending ?? true });
    return this;
  }
  limit(n: number) {
    this.max = n;
    return this;
  }
  single() {
    this.one = "single";
    return this;
  }
  maybeSingle() {
    this.one = "maybe";
    return this;
  }

  private run(): { data: unknown; error: null; count?: number } {
    let rows: Row[];
    if (this.mode === "insert") {
      rows = this.payload.map((r) => this.db.seed(this.table, r));
    } else {
      rows = this.db.rows(this.table).filter((r) => this.filters.every((f) => f(r)));
      if (this.mode === "update") for (const r of rows) Object.assign(r, this.patch);
    }
    if (this.countOnly) return { data: null, error: null, count: rows.length };
    rows = [...rows];
    for (const { column, ascending } of [...this.sorts].reverse()) {
      rows.sort((a, b) => {
        const x = String(pick(a, column) ?? "");
        const y = String(pick(b, column) ?? "");
        return (x < y ? -1 : x > y ? 1 : 0) * (ascending ? 1 : -1);
      });
    }
    if (this.max !== null) rows = rows.slice(0, this.max);
    const copies = rows.map((r) => structuredClone(r));
    if (this.one) return { data: copies[0] ?? null, error: null };
    return { data: copies, error: null };
  }

  then<A = { data: unknown; error: null; count?: number }, B = never>(
    onfulfilled?: ((value: { data: unknown; error: null; count?: number }) => A | PromiseLike<A>) | null,
    onrejected?: ((reason: unknown) => B | PromiseLike<B>) | null,
  ): PromiseLike<A | B> {
    return Promise.resolve()
      .then(() => this.run())
      .then(onfulfilled, onrejected);
  }
}
