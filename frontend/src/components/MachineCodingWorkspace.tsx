import { useEffect, useMemo, useState, type ChangeEvent } from "react";
import {
  SandpackCodeEditor,
  SandpackFileExplorer,
  SandpackLayout,
  SandpackPreview,
  SandpackProvider,
  useSandpack,
} from "@codesandbox/sandpack-react";
import { ImagePlus, PanelLeftClose, PanelLeftOpen, X } from "lucide-react";
import { MarkdownView } from "./MarkdownView";

function parseInitialFiles(rawSnapshot: string): Record<string, string> {
  const trimmed = (rawSnapshot || "").trim();
  if (trimmed.startsWith("{")) {
    try {
      const parsed = JSON.parse(trimmed) as Record<string, unknown>;
      const entries: Record<string, string> = {};
      for (const [k, v] of Object.entries(parsed)) {
        if (typeof v === "string") entries[k] = v;
      }
      if (Object.keys(entries).length > 0) return entries;
    } catch {
      // fall through to wrapping as /App.tsx
    }
  }
  return {
    "/App.tsx":
      trimmed ||
      `import { useState } from 'react';

export default function App() {
  const [count, setCount] = useState(0);
  return (
    <main style={{ fontFamily: 'sans-serif', padding: 24 }}>
      <h1>PeerPrep Machine Coding</h1>
      <button onClick={() => setCount((c) => c + 1)}>
        Count: {count}
      </button>
    </main>
  );
}
`,
  };
}

function FileMapSync({ onChange }: { onChange: (snapshot: string) => void }) {
  const { sandpack } = useSandpack();

  useEffect(() => {
    const fileMap: Record<string, string> = {};
    for (const [path, file] of Object.entries(sandpack.files)) {
      if (!path.startsWith("/node_modules")) {
        fileMap[path] = file.code;
      }
    }
    onChange(JSON.stringify(fileMap));
  }, [sandpack.files, onChange]);

  return null;
}

function ReadOnlySnapshotSync({ snapshot }: { snapshot: string }) {
  const { sandpack } = useSandpack();

  useEffect(() => {
    const nextFiles = parseInitialFiles(snapshot);
    for (const [path, code] of Object.entries(nextFiles)) {
      if (sandpack.files[path]?.code !== code) {
        sandpack.updateFile(path, code, true);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snapshot]);

  return null;
}

export function MachineCodingWorkspace({
  promptMd,
  initialCodeSnapshot,
  isReadOnly,
  screenshotB64,
  onCodeSnapshotChange,
  onScreenshotChange,
}: {
  promptMd: string;
  initialCodeSnapshot: string;
  isReadOnly: boolean;
  screenshotB64: string | null;
  onCodeSnapshotChange: (snapshot: string) => void;
  onScreenshotChange: (b64: string | null) => void;
}) {
  const [promptOpen, setPromptOpen] = useState(true);
  const files = useMemo(
    () => parseInitialFiles(initialCodeSnapshot),
    // Initialize once from the loaded attempt snapshot so Sandpack keeps local edit state
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  function handleUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      const base64 = result.includes(",") ? result.split(",")[1] : result;
      onScreenshotChange(base64 || null);
    };
    reader.readAsDataURL(file);
  }

  return (
    <div className="flex-1 flex min-h-0 overflow-hidden bg-[#0B0F17]">
      {/* Collapsible Prompt Rail (22%) */}
      {promptOpen ? (
        <aside className="w-72 xl:w-[22%] shrink-0 border-r border-[#243047] bg-[#121826] flex flex-col min-h-0">
          <div className="h-9 px-3 border-b border-[#243047] flex items-center justify-between text-xs font-mono text-[#94A3B8]">
            <span>Prompt</span>
            <button
              onClick={() => setPromptOpen(false)}
              title="Collapse prompt"
              className="hover:text-[#F1F5F9]"
            >
              <PanelLeftClose className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="flex-1 overflow-y-auto p-4">
            <MarkdownView content={promptMd} />
          </div>

          {/* Optional Screenshot Attachment */}
          <div className="border-t border-[#243047] p-3 space-y-2 bg-[#0B0F17]">
            <div className="flex items-center justify-between text-[11px] text-[#94A3B8]">
              <span>UI Screenshot (optional)</span>
              {screenshotB64 && !isReadOnly && (
                <button
                  onClick={() => onScreenshotChange(null)}
                  className="text-[#EF4444] hover:underline inline-flex items-center gap-0.5"
                >
                  <X className="w-3 h-3" />
                  Clear
                </button>
              )}
            </div>
            {screenshotB64 ? (
              <img
                src={`data:image/png;base64,${screenshotB64}`}
                alt="Attached UI screenshot"
                className="w-full h-24 object-cover rounded border border-[#243047]"
              />
            ) : !isReadOnly ? (
              <label className="flex items-center justify-center gap-1.5 text-xs text-[#38BDF8] border border-dashed border-[#243047] hover:border-[#38BDF8]/50 rounded-lg py-2.5 cursor-pointer transition-colors">
                <ImagePlus className="w-3.5 h-3.5" />
                Attach PNG/JPG
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={handleUpload}
                  className="hidden"
                />
              </label>
            ) : (
              <div className="text-[11px] text-[#94A3B8]">None attached</div>
            )}
          </div>
        </aside>
      ) : (
        <div className="w-9 shrink-0 border-r border-[#243047] bg-[#121826] flex flex-col items-center pt-2">
          <button
            onClick={() => setPromptOpen(true)}
            title="Show prompt"
            className="p-1.5 text-[#94A3B8] hover:text-[#F1F5F9]"
          >
            <PanelLeftOpen className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Sandpack Editor + Live Preview */}
      <div className="flex-1 min-w-0 min-h-0 flex flex-col">
        <SandpackProvider
          template="react-ts"
          theme="dark"
          files={files}
          options={{ activeFile: Object.keys(files)[0] || "/App.tsx" }}
          style={{ height: "100%", display: "flex", flexDirection: "column" }}
        >
          {isReadOnly ? (
            <ReadOnlySnapshotSync snapshot={initialCodeSnapshot} />
          ) : (
            <FileMapSync onChange={onCodeSnapshotChange} />
          )}
          <SandpackLayout style={{ flex: 1, height: "100%", borderRadius: 0, border: "none" }}>
            <SandpackFileExplorer style={{ height: "100%", minWidth: 140, maxWidth: 180 }} />
            <SandpackCodeEditor
              showLineNumbers
              showTabs
              readOnly={isReadOnly}
              style={{ height: "100%", flex: 1.25 }}
            />
            <SandpackPreview
              showOpenInCodeSandbox={false}
              showRefreshButton
              style={{ height: "100%", flex: 1 }}
            />
          </SandpackLayout>
        </SandpackProvider>
      </div>
    </div>
  );
}
