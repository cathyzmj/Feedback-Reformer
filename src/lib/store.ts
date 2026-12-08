// Server-only data access. Uses Supabase when its env vars are set,
// otherwise a local JSON file (.data/db.json) for offline development.
// Never import this from a client component: keys must stay on the server.

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { promises as fs } from "fs";
import path from "path";
import type { Analysis, ResponseRecord, SourceFilter } from "./types";
import type { PlayRun, RunSource, RunSummary } from "./playtest/types";

export interface Store {
  kind: "supabase" | "local";
  getResponse(id: string): Promise<ResponseRecord | null>;
  upsertResponses(rs: ResponseRecord[]): Promise<void>;
  listResponses(source?: SourceFilter): Promise<ResponseRecord[]>;
  nextCounter(): Promise<number>;
  getAnalysis(): Promise<Analysis | null>;
  saveAnalysis(a: Analysis): Promise<void>;
  clear(source: SourceFilter): Promise<number>;
  // Playtest runs (3D game)
  getRun(id: string): Promise<PlayRun | null>;
  getRuns(ids: string[]): Promise<PlayRun[]>; // with samples, in the order asked
  listRuns(): Promise<RunSummary[]>; // without samples, newest first
  upsertRuns(rs: PlayRun[]): Promise<void>;
  clearRuns(source: RunSource | "all"): Promise<number>;
  // Small shared JSON values (e.g. the AI-written fixes), so every server instance sees the same one
  getShared(id: number): Promise<unknown>;
  setShared(id: number, data: unknown): Promise<void>;
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
const summarize = ({ samples: _samples, ...rest }: PlayRun): RunSummary => rest;

// ---------------- Supabase ----------------

function supabaseStore(client: SupabaseClient): Store {
  const toRow = (r: ResponseRecord) => ({
    id: r.id,
    source: r.source,
    variant: r.variant,
    created_at: r.createdAt,
    updated_at: r.updatedAt,
    effort_score: r.effortScore,
    band: r.band,
    modules_completed: r.modulesCompleted,
    sim_is_careless: r.simIsCareless,
    record: r,
  });

  return {
    kind: "supabase",
    async getResponse(id) {
      const { data, error } = await client.from("responses").select("record").eq("id", id).maybeSingle();
      if (error) throw error;
      return (data?.record as ResponseRecord) ?? null;
    },
    async upsertResponses(rs) {
      for (let i = 0; i < rs.length; i += 500) {
        const { error } = await client.from("responses").upsert(rs.slice(i, i + 500).map(toRow));
        if (error) throw error;
      }
    },
    async listResponses(source = "all") {
      let q = client.from("responses").select("record").order("updated_at", { ascending: false }).range(0, 4999);
      if (source !== "all") q = q.eq("source", source);
      const { data, error } = await q;
      if (error) throw error;
      return (data ?? []).map((d) => d.record as ResponseRecord);
    },
    async nextCounter() {
      const { data, error } = await client.rpc("next_ab");
      if (error) throw error;
      return Number(data);
    },
    async getAnalysis() {
      const { data, error } = await client.from("analysis_cache").select("data").eq("id", 1).maybeSingle();
      if (error) throw error;
      return (data?.data as Analysis) ?? null;
    },
    async saveAnalysis(a) {
      const { error } = await client.from("analysis_cache").upsert({ id: 1, data: a });
      if (error) throw error;
    },
    async clear(source) {
      let q = client.from("responses").delete({ count: "exact" });
      q = source === "all" ? q.neq("id", "") : q.eq("source", source);
      const { error, count } = await q;
      if (error) throw error;
      if (source === "all") await client.from("analysis_cache").delete().eq("id", 1);
      return count ?? 0;
    },
    async getShared(id) {
      const { data, error } = await client.from("analysis_cache").select("data").eq("id", id).maybeSingle();
      if (error) throw error;
      return data?.data ?? null;
    },
    async setShared(id, data) {
      const { error } = await client.from("analysis_cache").upsert({ id, data });
      if (error) throw error;
    },
    async getRun(id) {
      const { data, error } = await client.from("playtest_runs").select("summary, samples").eq("id", id).maybeSingle();
      if (error) throw error;
      return data ? ({ ...(data.summary as RunSummary), samples: data.samples } as PlayRun) : null;
    },
    async getRuns(ids) {
      if (!ids.length) return [];
      const { data, error } = await client.from("playtest_runs").select("id, summary, samples").in("id", ids);
      if (error) throw error;
      const byId = new Map((data ?? []).map((d) => [d.id as string, { ...(d.summary as RunSummary), samples: d.samples } as PlayRun]));
      return ids.map((id) => byId.get(id)).filter((r): r is PlayRun => !!r);
    },
    async listRuns() {
      const { data, error } = await client.from("playtest_runs").select("summary").order("updated_at", { ascending: false }).range(0, 1999);
      if (error) throw error;
      return (data ?? []).map((d) => d.summary as RunSummary);
    },
    async upsertRuns(rs) {
      for (let i = 0; i < rs.length; i += 50) {
        const rows = rs.slice(i, i + 50).map((r) => ({
          id: r.id,
          source: r.source,
          variant: r.variant,
          live: r.live,
          created_at: r.createdAt,
          updated_at: r.updatedAt,
          summary: summarize(r),
          samples: r.samples,
        }));
        const { error } = await client.from("playtest_runs").upsert(rows);
        if (error) throw error;
      }
    },
    async clearRuns(source) {
      let q = client.from("playtest_runs").delete({ count: "exact" });
      q = source === "all" ? q.neq("id", "") : q.eq("source", source);
      const { error, count } = await q;
      if (error) throw error;
      return count ?? 0;
    },
  };
}

// ---------------- Local JSON file ----------------

interface LocalDb {
  responses: Record<string, ResponseRecord>;
  counter: number;
  analysis: Analysis | null;
  runs?: Record<string, PlayRun>;
  shared?: Record<string, unknown>;
}

function localStore(): Store {
  const file = path.join(process.cwd(), ".data", "db.json");
  let queue: Promise<unknown> = Promise.resolve();

  async function read(): Promise<LocalDb> {
    try {
      return JSON.parse(await fs.readFile(file, "utf8")) as LocalDb;
    } catch {
      return { responses: {}, counter: 0, analysis: null };
    }
  }
  async function write(db: LocalDb) {
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, JSON.stringify(db));
  }
  // Serialise read-modify-write cycles within this process
  function tx<T>(fn: (db: LocalDb) => T | Promise<T>): Promise<T> {
    const run = queue.then(async () => {
      const db = await read();
      const out = await fn(db);
      await write(db);
      return out;
    });
    queue = run.catch(() => undefined);
    return run;
  }

  return {
    kind: "local",
    async getResponse(id) {
      return (await read()).responses[id] ?? null;
    },
    upsertResponses: (rs) =>
      tx((db) => {
        for (const r of rs) db.responses[r.id] = r;
      }),
    async listResponses(source = "all") {
      const all = Object.values((await read()).responses);
      return all
        .filter((r) => source === "all" || r.source === source)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    },
    nextCounter: () => tx((db) => ++db.counter),
    async getAnalysis() {
      return (await read()).analysis;
    },
    saveAnalysis: (a) =>
      tx((db) => {
        db.analysis = a;
      }),
    clear: (source) =>
      tx((db) => {
        let n = 0;
        for (const [id, r] of Object.entries(db.responses)) {
          if (source === "all" || r.source === source) {
            delete db.responses[id];
            n++;
          }
        }
        if (source === "all") db.analysis = null;
        return n;
      }),
    async getShared(id) {
      return (await read()).shared?.[id] ?? null;
    },
    setShared: (id, data) =>
      tx((db) => {
        db.shared = { ...db.shared, [id]: data };
      }),
    async getRun(id) {
      return (await read()).runs?.[id] ?? null;
    },
    async getRuns(ids) {
      const runs = (await read()).runs ?? {};
      return ids.map((id) => runs[id]).filter((r): r is PlayRun => !!r);
    },
    async listRuns() {
      return Object.values((await read()).runs ?? {})
        .map(summarize)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    },
    upsertRuns: (rs) =>
      tx((db) => {
        db.runs ??= {};
        for (const r of rs) db.runs[r.id] = r;
      }),
    clearRuns: (source) =>
      tx((db) => {
        let n = 0;
        for (const [id, r] of Object.entries(db.runs ?? {})) {
          if (source === "all" || r.source === source) {
            delete db.runs![id];
            n++;
          }
        }
        return n;
      }),
  };
}

let cached: Store | null = null;

export function getStore(): Store {
  if (cached) return cached;
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  cached =
    url && key
      ? supabaseStore(createClient(url, key, { auth: { persistSession: false } }))
      : localStore();
  return cached;
}
