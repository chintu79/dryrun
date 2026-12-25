import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import { Excalidraw, exportToBlob } from "@excalidraw/excalidraw";
import type {
  AppState,
  ExcalidrawImperativeAPI,
} from "@excalidraw/excalidraw/types/types";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/types/element/types";
import { PanelRightClose, PanelRightOpen } from "lucide-react";
import { MarkdownView } from "./MarkdownView";

export interface SystemDesignHandle {
  exportPngBase64: () => Promise<string | null>;
}

// Excalidraw theme="dark" applies `invert(93%) hue-rotate(180deg)` to the canvas,
// so `#ffffff` renders as dark zinc (#121212). Passing `#09090b` would invert to white.
const EXCALIDRAW_LIGHT_BG_FOR_DARK_FILTER = "#ffffff";

function parseInitialScene(rawSnapshot: string): {
  elements?: readonly ExcalidrawElement[];
  appState?: Partial<AppState>;
} | null {
  const trimmed = (rawSnapshot || "").trim();
  if (!trimmed.startsWith("{")) return null;
  try {
    const parsed = JSON.parse(trimmed);
    if (Array.isArray(parsed.elements)) {
      return {
        elements: parsed.elements,
        appState: {
          theme: "dark",
          viewBackgroundColor: EXCALIDRAW_LIGHT_BG_FOR_DARK_FILTER,
        },
      };
    }
  } catch {
    // ignore invalid scene JSON
  }
  return null;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      resolve(result.includes(",") ? result.split(",")[1] : result);
    };
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

export const SystemDesignWorkspace = forwardRef<
  SystemDesignHandle,
  {
    promptMd: string;
    initialCodeSnapshot: string;
    notes: string;
    isReadOnly: boolean;
    onSceneChange: (sceneJson: string) => void;
    onNotesChange: (notes: string) => void;
  }
>(function SystemDesignWorkspace(
  {
    promptMd,
    initialCodeSnapshot,
    notes,
    isReadOnly,
    onSceneChange,
    onNotesChange,
  },
  ref
) {
  const [notesOpen, setNotesOpen] = useState(true);
  const [panelTab, setPanelTab] = useState<"notes" | "prompt">("notes");
  const apiRef = useRef<ExcalidrawImperativeAPI | null>(null);
  const initialScene = useMemo(
    () => parseInitialScene(initialCodeSnapshot),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  // Sync live scene updates when interviewer watches in read-only mode
  useEffect(() => {
    if (!isReadOnly || !apiRef.current) return;
    const parsed = parseInitialScene(initialCodeSnapshot);
    if (parsed?.elements) {
      apiRef.current.updateScene({
        elements: parsed.elements,
        appState: {
          theme: "dark",
          viewBackgroundColor: EXCALIDRAW_LIGHT_BG_FOR_DARK_FILTER,
        },
      });
    }
  }, [isReadOnly, initialCodeSnapshot]);

  useImperativeHandle(ref, () => ({
    async exportPngBase64() {
      const api = apiRef.current;
      if (!api) return null;
      const elements = api.getSceneElements();
      if (!elements || elements.length === 0) return null;
      try {
        const blob = await exportToBlob({
          elements,
          appState: {
            ...api.getAppState(),
            exportBackground: true,
            exportWithDarkMode: true,
            theme: "dark",
            viewBackgroundColor: EXCALIDRAW_LIGHT_BG_FOR_DARK_FILTER,
          },
          files: api.getFiles(),
          mimeType: "image/png",
        });
        return await blobToBase64(blob);
      } catch {
        return null;
      }
    },
  }));

  return (
    <div className="flex-1 flex min-h-0 overflow-hidden bg-[#0B0F17]">
      {/* Full-bleed Excalidraw Canvas (75%) */}
      <div className="flex-1 min-w-0 min-h-0 relative bg-zinc-950">
        <Excalidraw
          excalidrawAPI={(api) => {
            apiRef.current = api;
            api.updateScene({
              appState: {
                theme: "dark",
                viewBackgroundColor: EXCALIDRAW_LIGHT_BG_FOR_DARK_FILTER,
              },
            });
          }}
          theme="dark"
          viewModeEnabled={isReadOnly}
          initialData={
            initialScene ?? {
              appState: {
                theme: "dark",
                viewBackgroundColor: EXCALIDRAW_LIGHT_BG_FOR_DARK_FILTER,
              },
            }
          }
          onChange={(elements) => {
            if (isReadOnly) return;
            onSceneChange(JSON.stringify({ elements }));
          }}
        />
      </div>

      {/* Collapsible Architecture Notes & Prompt Panel (25%) */}
      {notesOpen ? (
        <aside className="w-80 xl:w-[25%] shrink-0 border-l border-[#243047] bg-[#121826] flex flex-col min-h-0">
          <div className="h-9 px-3 border-b border-[#243047] flex items-center justify-between text-xs font-mono text-[#94A3B8]">
            <div className="flex items-center gap-1">
              <button
                onClick={() => setPanelTab("notes")}
                className={`px-2 py-0.5 rounded ${
                  panelTab === "notes"
                    ? "bg-[#1A2235] text-[#F1F5F9]"
                    : "hover:text-[#F1F5F9]"
                }`}
              >
                Notes
              </button>
              <button
                onClick={() => setPanelTab("prompt")}
                className={`px-2 py-0.5 rounded ${
                  panelTab === "prompt"
                    ? "bg-[#1A2235] text-[#F1F5F9]"
                    : "hover:text-[#F1F5F9]"
                }`}
              >
                Prompt
              </button>
            </div>
            <button
              onClick={() => setNotesOpen(false)}
              title="Collapse panel"
              className="hover:text-[#F1F5F9]"
            >
              <PanelRightClose className="w-3.5 h-3.5" />
            </button>
          </div>

          {panelTab === "prompt" ? (
            <div className="flex-1 overflow-y-auto p-4">
              <MarkdownView content={promptMd} />
            </div>
          ) : (
            <textarea
              readOnly={isReadOnly}
              value={notes}
              onChange={(e) => onNotesChange(e.target.value)}
              placeholder={
                "## Requirements\n- ...\n\n## Components & APIs\n- ...\n\n## Scaling & Trade-offs\n- ..."
              }
              className="flex-1 w-full resize-none bg-[#0B0F17] p-4 text-xs font-mono text-[#F1F5F9] focus:outline-none"
            />
          )}
        </aside>
      ) : (
        <div className="w-9 shrink-0 border-l border-[#243047] bg-[#121826] flex flex-col items-center pt-2">
          <button
            onClick={() => setNotesOpen(true)}
            title="Show notes & prompt"
            className="p-1.5 text-[#94A3B8] hover:text-[#F1F5F9]"
          >
            <PanelRightOpen className="w-4 h-4" />
          </button>
        </div>
      )}
    </div>
  );
});
