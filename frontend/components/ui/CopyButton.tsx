"use client";

import { useState } from "react";

export function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  const [result, setResult] = useState("");
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setResult("Copied");
    } catch {
      setResult("Could not copy");
    }
    setTimeout(() => setResult(""), 1800);
  }
  return (
    <button type="button" className="btn" onClick={copy}>
      <span aria-live="polite">{result || label}</span>
    </button>
  );
}
