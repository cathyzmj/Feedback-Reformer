"use client";

import { useEffect, useState } from "react";
import type { AssignResponse, Variant } from "@/lib/types";

const KEY = "questline:session";
let inflight: Promise<AssignResponse> | null = null; // guards React strict-mode double effects

export function readSession(): AssignResponse | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as AssignResponse) : null;
  } catch {
    return null;
  }
}

export function clearSession() {
  sessionStorage.removeItem(KEY);
}

export async function assign(forceVariant?: Variant): Promise<AssignResponse> {
  if (!inflight) {
    inflight = fetch("/api/assign", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ forceVariant }),
    })
      .then((r) => {
        if (!r.ok) throw new Error(`Assign failed (${r.status})`);
        return r.json() as Promise<AssignResponse>;
      })
      .then((a) => {
        sessionStorage.setItem(KEY, JSON.stringify(a));
        return a;
      })
      .finally(() => {
        inflight = null;
      });
  }
  return inflight;
}

/** Re-uses this tab's assignment if it matches the variant, otherwise creates one. */
export function useAssignment(variant: Variant) {
  const [assignment, setAssignment] = useState<AssignResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const existing = readSession();
    if (existing && existing.variant === variant) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- syncing from browser-only storage
      setAssignment(existing);
      return;
    }
    assign(variant).then(setAssignment, (e) => setError(String(e?.message ?? e)));
  }, [variant]);

  return { assignment, error };
}
