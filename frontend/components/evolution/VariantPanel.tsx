"use client";

import dynamic from "next/dynamic";

import { CopyButton } from "@/components/ui/CopyButton";
import { mb, ms } from "@/lib/format";
import type { Variant } from "@/lib/types";

import { statusText } from "./FamilyTree";

const CodeEditor = dynamic(() => import("@/components/editor/CodeEditor"), { ssr: false });

export function VariantPanel({ variant }: { variant: Variant }) {
  const original = variant.id === "g0";
  return (
    <section aria-label="Selected variant" className="panel grid grid-cols-[minmax(0,1fr)] gap-4 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-prose">
          <h2 className="text-lg font-semibold">{original ? "Original program" : variant.id}</h2>
          {!original && variant.idea && <p className="mt-1 text-mist/90">{variant.idea}</p>}
        </div>
        <CopyButton text={variant.code} label="Copy code" />
      </div>
      <p className="text-fog">
        {variant.score
          ? `${ms(variant.score.time_ms)} CPU time, ${mb(variant.score.memory_kb)} peak memory`
          : statusText(variant)}
        {variant.tests_total > 0 && `. ${variant.tests_passed} of ${variant.tests_total} tests passed`}
        {variant.provider && `. Written by ${variant.provider}`}
      </p>
      {variant.error && (
        <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-deep p-3 font-mono text-sm text-bad">
          {variant.error}
        </pre>
      )}
      <CodeEditor value={variant.code} label={`Code of ${variant.id}`} height="360px" />
    </section>
  );
}
