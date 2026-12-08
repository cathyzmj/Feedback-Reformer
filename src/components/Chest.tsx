"use client";

import { motion } from "motion/react";

// Original treasure-chest illustration (no third-party game art).
export default function Chest({ open = false, size = 120, bonus = false }: { open?: boolean; size?: number; bonus?: boolean }) {
  const body = bonus ? "#7c3aed" : "#b45309";
  const trim = bonus ? "#c4b5fd" : "#f5c451";
  return (
    <svg width={size} height={size} viewBox="0 0 120 120" aria-hidden>
      {open && (
        <motion.circle
          cx="60"
          cy="62"
          r="40"
          fill={trim}
          initial={{ opacity: 0, scale: 0.4 }}
          animate={{ opacity: [0, 0.55, 0.25], scale: [0.4, 1.2, 1] }}
          transition={{ duration: 0.9 }}
          style={{ filter: "blur(14px)", transformOrigin: "60px 62px" }}
        />
      )}
      {/* body */}
      <rect x="20" y="58" width="80" height="44" rx="6" fill={body} />
      <rect x="20" y="58" width="80" height="8" fill={trim} opacity="0.9" />
      <rect x="54" y="66" width="12" height="16" rx="2" fill={trim} />
      <rect x="20" y="58" width="6" height="44" fill={trim} opacity="0.7" />
      <rect x="94" y="58" width="6" height="44" fill={trim} opacity="0.7" />
      {/* lid */}
      <motion.g
        style={{ originX: 0, originY: 1 }}
        initial={false}
        animate={{ rotate: open ? -32 : 0, y: open ? -8 : 0 }}
        transition={{ type: "spring", stiffness: 180, damping: 12 }}
      >
        <path d="M20 58 V44 Q60 22 100 44 V58 Z" fill={body} />
        <path d="M20 58 V52 H100 V58 Z" fill={trim} opacity="0.9" />
        <rect x="54" y="38" width="12" height="20" rx="2" fill={trim} />
      </motion.g>
    </svg>
  );
}
