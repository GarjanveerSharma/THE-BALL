"use client";

import { cpp } from "@codemirror/lang-cpp";
import CodeMirror, { EditorView } from "@uiw/react-codemirror";
import { useMemo } from "react";

interface Props {
  value: string;
  onChange?: (value: string) => void;
  label: string;
  height?: string;
}

export default function CodeEditor({ value, onChange, label, height = "440px" }: Props) {
  const extensions = useMemo(
    () => [cpp(), EditorView.contentAttributes.of({ "aria-label": label })],
    [label],
  );
  return (
    <CodeMirror
      value={value}
      onChange={onChange}
      readOnly={!onChange}
      extensions={extensions}
      theme="dark"
      height={height}
      indentWithTab={false}
      basicSetup={{ tabSize: 4, autocompletion: false, highlightActiveLine: !!onChange }}
      className="overflow-hidden rounded-xl border border-line"
    />
  );
}
