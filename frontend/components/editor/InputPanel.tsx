"use client";

import { useState } from "react";

const MAX_INPUTS = 10;

interface Props {
  inputs: string[];
  onChange: (inputs: string[]) => void;
  error?: string;
}

export function InputPanel({ inputs, onChange, error }: Props) {
  const [selected, setSelected] = useState(0);
  const current = Math.min(selected, inputs.length - 1);

  function remove() {
    onChange(inputs.filter((_, i) => i !== current));
    setSelected(Math.max(0, current - 1));
  }

  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center gap-2">
        {inputs.map((_, i) => (
          <button
            key={i}
            type="button"
            aria-pressed={i === current}
            onClick={() => setSelected(i)}
            className={`btn px-4 ${i === current ? "bg-white/20" : ""}`}
          >
            Input {i + 1}
          </button>
        ))}
        {inputs.length < MAX_INPUTS && (
          <button
            type="button"
            className="btn px-4"
            onClick={() => {
              onChange([...inputs, ""]);
              setSelected(inputs.length);
            }}
          >
            Add input
          </button>
        )}
      </div>
      <label htmlFor="sample" className="sr-only">Sample input {current + 1}</label>
      <textarea
        id="sample"
        value={inputs[current]}
        onChange={(e) => onChange(inputs.map((v, i) => (i === current ? e.target.value : v)))}
        rows={7}
        spellCheck={false}
        placeholder="Exactly what the program reads from standard input"
        aria-invalid={!!error}
        aria-describedby="sample-error"
        className="field resize-y font-mono text-sm"
      />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p id="sample-error" aria-live="polite" className="text-sm text-bad">{error}</p>
        {inputs.length > 1 && (
          <button type="button" className="btn px-4" onClick={remove}>Remove input {current + 1}</button>
        )}
      </div>
    </div>
  );
}
