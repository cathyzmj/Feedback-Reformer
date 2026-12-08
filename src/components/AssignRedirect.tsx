"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { Variant } from "@/lib/types";
import { assign } from "./useAssignment";

export default function AssignRedirect() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const v = new URLSearchParams(location.search).get("v");
    const forced: Variant | undefined = v === "A" || v === "B" ? v : undefined;
    assign(forced).then(
      (a) => router.replace(`/play/${a.variant.toLowerCase()}`),
      (e) => setError(String(e?.message ?? e)),
    );
  }, [router]);

  return (
    <main className="starfield flex flex-1 items-center justify-center p-8 text-center">
      <p className="font-display text-xl text-gold-soft">
        {error ? `Something went wrong: ${error}` : "Lighting your lantern…"}
      </p>
    </main>
  );
}
