import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import Editor from "@monaco-editor/react";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Cloud,
  Loader2,
  Play,
  Send,
  Timer,
  XCircle,
} from "lucide-react";
import { MarkdownView } from "../components/MarkdownView";
import type { SystemDesignHandle } from "../components/SystemDesignWorkspace";

const MachineCodingWorkspace = lazy(() =>
  import("../components/MachineCodingWorkspace").then((m) => ({
    default: m.MachineCodingWorkspace,
  }))
);
const SystemDesignWorkspace = lazy(() =>
  import("../components/SystemDesignWorkspace").then((m) => ({
    default: m.SystemDesignWorkspace,
  }))
);
import { useAuth } from "../context/AuthContext";
import { apiFetch, ApiError } from "../lib/api";
import { formatTimer, LANGUAGE_LABELS, ROUND_META } from "../lib/format";
import type { AttemptDetail, SupportedLanguage, TestRunResult } from "../lib/types";

type SaveState = "saved" | "saving" | "dirty" | "error";

const MONACO_LANG_MAP: Record<SupportedLanguage, string> = {
  python: "python",
  javascript: "javascript",
  typescript: "typescript",
  cpp: "cpp",
  java: "java",
};

export function AttemptWorkspacePage() {
  const { attemptId } = useParams<{ attemptId: string }>();
  const { user } = useAuth();
  const navigate = useNavigate();

  const [attempt, setAttempt] = useState<AttemptDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [code, setCode] = useState("");
  const [notes, setNotes] = useState("");
  const [language, setLanguage] = useState<SupportedLanguage>("python");
  const [saveState, setSaveState] = useState<SaveState>("saved");
  const [submitting, setSubmitting] = useState(false);
  const [runningTests, setRunningTests] = useState(false);
  const [testRun, setTestRun] = useState<TestRunResult | null>(null);
  const [consoleTab, setConsoleTab] = useState<"tests" | "notes">("tests");
  const [screenshotB64, setScreenshotB64] = useState<string | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const systemDesignRef = useRef<SystemDesignHandle | null>(null);

  // Server-authoritative timer tracking
  const deadlineMsRef = useRef<number | null>(null);
  const [remainingSec, setRemainingSec] = useState<number>(0);
  const autoSubmittedRef = useRef(false);
  const saveTimerRef = useRef<number | null>(null);
  const latestDraftRef = useRef({ code: "", notes: "", language: "python" as SupportedLanguage });

  latestDraftRef.current = { code, notes, language };

  const syncClockFromServer = useCallback((serverNowIso: string, serverRemaining: number) => {
    const serverNowMs = new Date(serverNowIso).getTime();
    const localNowMs = Date.now();
    // Anchor deadline on local clock adjusted by server remaining seconds
    const skewAdjustedDeadline = localNowMs + serverRemaining * 1000;
    if (!Number.isNaN(serverNowMs)) {
      deadlineMsRef.current = skewAdjustedDeadline;
    }
    setRemainingSec(serverRemaining);
  }, []);

  const loadAttempt = useCallback(
    async (isInitial = false) => {
      if (!attemptId) return;
      if (isInitial) setLoading(true);
      try {
        const data = await apiFetch<AttemptDetail>(`/api/attempts/${attemptId}`);
        setAttempt(data);
        setCode(data.code_snapshot || "");
        setNotes(data.notes_md || "");
        setLanguage(data.language || "python");
        setLastSyncedAt(data.updated_at);
        syncClockFromServer(data.server_now, data.remaining_sec);
      } catch (err) {
        if (isInitial) {
          setError(err instanceof ApiError ? err.message : "Failed to load attempt");
        }
      } finally {
        if (isInitial) setLoading(false);
      }
    },
    [attemptId, syncClockFromServer]
  );

  useEffect(() => {
    loadAttempt(true);
  }, [loadAttempt]);

  const isOwner = attempt?.solved_by === user?.id;
  const isReadOnly = !isOwner || attempt?.status !== "in_progress";

  // Live read-only polling for interviewer watching an active candidate attempt
  useEffect(() => {
    if (!attempt || isOwner || attempt.status !== "in_progress") return;
    const poll = window.setInterval(() => {
      loadAttempt(false);
    }, 3000);
    return () => window.clearInterval(poll);
  }, [attempt?.id, attempt?.status, isOwner, loadAttempt]);

  const persistDraft = useCallback(async () => {
    if (!attemptId || isReadOnly) return;
    setSaveState("saving");
    try {
      const res = await apiFetch<{
        server_now: string;
        remaining_sec: number;
      }>(`/api/attempts/${attemptId}`, {
        method: "PATCH",
        body: JSON.stringify({
          code_snapshot: latestDraftRef.current.code,
          notes_md: latestDraftRef.current.notes,
          language: latestDraftRef.current.language,
        }),
      });
      syncClockFromServer(res.server_now, res.remaining_sec);
      setSaveState("saved");
    } catch {
      setSaveState("error");
    }
  }, [attemptId, isReadOnly, syncClockFromServer]);

  const scheduleAutosave = useCallback(() => {
    if (isReadOnly) return;
    setSaveState("dirty");
    if (saveTimerRef.current) {
      window.clearTimeout(saveTimerRef.current);
    }
    saveTimerRef.current = window.setTimeout(() => {
      persistDraft();
    }, 1200);
  }, [isReadOnly, persistDraft]);

  const handleSubmit = useCallback(
    async (isAuto = false) => {
      if (!attemptId || isReadOnly || submitting) return;
      if (!isAuto && !window.confirm("Submit and lock this attempt? You won't be able to edit it afterward.")) {
        return;
      }
      if (saveTimerRef.current) {
        window.clearTimeout(saveTimerRef.current);
      }
      setSubmitting(true);
      setError("");
      try {
        let diagramPngB64: string | null = null;
        if (attempt?.round_type === "system_design" && systemDesignRef.current) {
          diagramPngB64 = await systemDesignRef.current.exportPngBase64();
        }
        await apiFetch(`/api/attempts/${attemptId}/submit`, {
          method: "POST",
          body: JSON.stringify({
            code_snapshot: latestDraftRef.current.code,
            notes_md: latestDraftRef.current.notes,
            language: latestDraftRef.current.language,
            diagram_png_b64: diagramPngB64,
            ui_screenshot_b64: screenshotB64,
          }),
        });
        navigate(`/attempts/${attemptId}/report`);
      } catch (err) {
        setError(err instanceof ApiError ? err.message : "Failed to submit attempt");
      } finally {
        setSubmitting(false);
      }
    },
    [attemptId, isReadOnly, submitting, navigate, attempt?.round_type, screenshotB64]
  );

  async function handleRunTests() {
    if (!attemptId || runningTests) return;
    setRunningTests(true);
    setConsoleTab("tests");
    setError("");
    try {
      const res = await apiFetch<TestRunResult>(
        `/api/attempts/${attemptId}/run`,
        {
          method: "POST",
          body: JSON.stringify({
            code_snapshot: latestDraftRef.current.code,
            language: latestDraftRef.current.language,
          }),
        }
      );
      setTestRun(res);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to run tests");
    } finally {
      setRunningTests(false);
    }
  }

  // Tick timer every second and auto-submit when expired
  useEffect(() => {
    if (!attempt || attempt.status !== "in_progress") return;
    const interval = window.setInterval(() => {
      if (deadlineMsRef.current === null) return;
      const secsLeft = Math.max(0, Math.ceil((deadlineMsRef.current - Date.now()) / 1000));
      setRemainingSec(secsLeft);
      if (secsLeft === 0 && isOwner && !autoSubmittedRef.current) {
        autoSubmittedRef.current = true;
        handleSubmit(true);
      }
    }, 500);
    return () => window.clearInterval(interval);
  }, [attempt, isOwner, handleSubmit]);

  // Warn before closing tab with unsaved changes
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (!isReadOnly && (saveState === "dirty" || saveState === "saving")) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [isReadOnly, saveState]);

  if (loading) {
    return (
      <div className="h-screen bg-[#0B0F17] text-[#94A3B8] flex items-center justify-center text-sm">
        Loading attempt workspace...
      </div>
    );
  }

  if (!attempt) {
    return (
      <div className="h-screen bg-[#0B0F17] text-[#F1F5F9] flex flex-col items-center justify-center gap-4 p-6">
        <div className="text-[#EF4444]">{error || "Attempt not found"}</div>
        <button
          onClick={() => navigate("/rooms")}
          className="text-sm text-[#38BDF8] hover:underline"
        >
          Back to Rooms
        </button>
      </div>
    );
  }

  const ratioLeft =
    attempt.time_limit_sec > 0 ? remainingSec / attempt.time_limit_sec : 0;
  const timerState: "normal" | "warn" | "critical" | "expired" =
    attempt.status !== "in_progress"
      ? "normal"
      : remainingSec === 0
      ? "expired"
      : remainingSec <= 60
      ? "critical"
      : ratioLeft <= 0.2
      ? "warn"
      : "normal";

  const timerClass =
    timerState === "critical" || timerState === "expired"
      ? "bg-red-500/15 text-red-400 border-red-500/40"
      : timerState === "warn"
      ? "bg-amber-500/15 text-amber-300 border-amber-500/40 animate-pulse"
      : "bg-sky-500/10 text-[#38BDF8] border-sky-500/30";

  const isDsa = attempt.round_type === "dsa";
  const isMachineCoding = attempt.round_type === "machine_coding";
  const isSystemDesign = attempt.round_type === "system_design";

  return (
    <div className="h-screen bg-[#0B0F17] text-[#F1F5F9] flex flex-col overflow-hidden">
      {/* Locked 48px Workspace Header */}
      <header className="h-12 shrink-0 border-b border-[#243047] bg-[#121826] px-4 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            onClick={async () => {
              if (!isReadOnly && saveState === "dirty") {
                if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
                await persistDraft();
              }
              navigate(`/rooms/${attempt.room_id}`);
            }}
            className="inline-flex items-center gap-1 text-xs text-[#94A3B8] hover:text-[#F1F5F9] shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Hub
          </button>
          <span className="text-[#243047]">|</span>
          <span
            className={`hidden sm:inline-block text-[10px] font-medium px-2 py-0.5 rounded-full border shrink-0 ${
              ROUND_META[attempt.round_type].badgeClass
            }`}
          >
            {ROUND_META[attempt.round_type].label}
          </span>
          <h1 className="text-sm font-semibold truncate">{attempt.title}</h1>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          {attempt.status === "in_progress" ? (
            <div
              className={`inline-flex items-center gap-1.5 font-mono text-sm font-semibold px-3 py-1 rounded-md border ${timerClass}`}
            >
              <Timer className="w-3.5 h-3.5" />
              <span>{formatTimer(remainingSec)}</span>
            </div>
          ) : (
            <div className="inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
              <CheckCircle2 className="w-3.5 h-3.5" />
              Submitted ({formatTimer(attempt.duration_sec ?? 0)})
            </div>
          )}

          {!isReadOnly && (
            <span className="hidden sm:inline-flex items-center gap-1 text-[11px] text-[#94A3B8]">
              <Cloud className="w-3.5 h-3.5" />
              {saveState === "saving"
                ? "Saving..."
                : saveState === "dirty"
                ? "Unsaved"
                : saveState === "error"
                ? "Save failed"
                : "Saved"}
            </span>
          )}

          {!isReadOnly && (
            <button
              onClick={() => handleSubmit(false)}
              disabled={submitting}
              className="inline-flex items-center gap-1.5 bg-[#38BDF8] hover:bg-sky-400 disabled:opacity-60 text-[#0B0F17] font-semibold text-xs px-3 py-1.5 rounded-md transition-colors"
            >
              <Send className="w-3.5 h-3.5" />
              {submitting ? "Submitting..." : "Submit"}
            </button>
          )}
        </div>
      </header>

      {/* Interviewer Read-Only Live View Banner */}
      {!isOwner && attempt.status === "in_progress" && (
        <div className="bg-sky-500/10 border-b border-sky-500/30 text-xs px-4 py-2 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 text-sky-200">
            <span className="w-2 h-2 rounded-full bg-[#22C55E] animate-pulse" />
            <span className="font-semibold">Read-Only Live View</span>
            <span className="text-[#94A3B8]">
              Watching {attempt.solver_name}&apos;s progress (auto-updates every 3s)
            </span>
          </div>
          <div className="flex items-center gap-3 text-[11px] font-mono text-[#94A3B8]">
            {lastSyncedAt && (
              <span>
                Last saved: {new Date(lastSyncedAt).toLocaleTimeString()}
              </span>
            )}
            <button
              onClick={() => loadAttempt(false)}
              className="text-[#38BDF8] hover:underline"
            >
              Refresh now
            </button>
          </div>
        </div>
      )}

      {/* Critical / Submitted Banner */}
      {timerState === "critical" && (
        <div className="bg-red-500/15 border-b border-red-500/30 text-red-300 text-xs px-4 py-1.5 flex items-center gap-2 shrink-0">
          <AlertTriangle className="w-3.5 h-3.5" />
          Under 60 seconds remaining — your draft will auto-submit when the timer reaches 00:00.
        </div>
      )}
      {attempt.status !== "in_progress" && (
        <div className="bg-[#1A2235] border-b border-[#243047] text-xs px-4 py-2 flex items-center justify-between gap-3 shrink-0">
          <span className="text-[#94A3B8]">
            This attempt is locked and read-only.
            {attempt.late_submission ? " (Marked as late past grace window.)" : ""}
          </span>
          <button
            onClick={() => navigate(`/attempts/${attempt.id}/report`)}
            className="text-[#38BDF8] font-medium hover:underline"
          >
            View AI Evaluation Report →
          </button>
        </div>
      )}
      {error && (
        <div className="bg-red-500/10 border-b border-red-500/30 text-[#EF4444] text-xs px-4 py-1.5 shrink-0">
          {error}
        </div>
      )}

      {/* Workspace Body */}
      {isDsa ? (
        <div className="flex-1 flex flex-col lg:flex-row min-h-0">
          {/* Left: Prompt & Public Test Cases */}
          <div className="lg:w-[38%] border-b lg:border-b-0 lg:border-r border-[#243047] overflow-y-auto p-5 bg-[#0B0F17]">
            <MarkdownView content={attempt.prompt_md} />

            {attempt.round_type === "dsa" && (
              <div className="mt-6 pt-4 border-t border-[#243047]">
                <div className="flex items-center justify-between mb-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-[#94A3B8]">
                    Public Test Cases
                  </h3>
                  {attempt.hidden_test_count > 0 && (
                    <span className="text-[11px] font-mono text-[#94A3B8]">
                      + {attempt.hidden_test_count} hidden
                    </span>
                  )}
                </div>
                {attempt.public_test_cases.length === 0 ? (
                  <div className="text-xs text-[#94A3B8]">No public test cases defined.</div>
                ) : (
                  <div className="space-y-2">
                    {attempt.public_test_cases.map((tc, i) => (
                      <div
                        key={i}
                        className="bg-[#121826] border border-[#243047] rounded-lg p-3 text-xs font-mono space-y-1.5"
                      >
                        <div className="text-[#94A3B8]">Input:</div>
                        <pre className="whitespace-pre-wrap text-[#F1F5F9]">{tc.input || "(empty)"}</pre>
                        <div className="text-[#94A3B8]">Expected:</div>
                        <pre className="whitespace-pre-wrap text-[#22C55E]">{tc.expected_output}</pre>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Right: Monaco Editor + Notes */}
          <div className="flex-1 flex flex-col min-w-0 min-h-0">
            <div className="h-9 shrink-0 border-b border-[#243047] bg-[#121826] px-3 flex items-center justify-between">
              <span className="text-xs font-mono text-[#94A3B8]">
                Solution Editor
              </span>
              <select
                value={language}
                disabled={isReadOnly}
                onChange={(e) => {
                  const next = e.target.value as SupportedLanguage;
                  setLanguage(next);
                  latestDraftRef.current.language = next;
                  scheduleAutosave();
                }}
                className="bg-[#0B0F17] border border-[#243047] rounded px-2 py-0.5 text-xs text-[#F1F5F9] focus:outline-none focus:border-[#38BDF8]"
              >
                {(Object.keys(LANGUAGE_LABELS) as SupportedLanguage[]).map((l) => (
                  <option key={l} value={l}>
                    {LANGUAGE_LABELS[l]}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex-[7] min-h-[240px]">
              <Editor
                height="100%"
                theme="vs-dark"
                language={MONACO_LANG_MAP[language]}
                value={code}
                onChange={(val) => {
                  const next = val ?? "";
                  setCode(next);
                  latestDraftRef.current.code = next;
                  scheduleAutosave();
                }}
                options={{
                  readOnly: isReadOnly,
                  minimap: { enabled: false },
                  fontFamily: "JetBrains Mono, monospace",
                  fontSize: 13,
                  automaticLayout: true,
                  scrollBeyondLastLine: false,
                  padding: { top: 12 },
                }}
              />
            </div>
            <div className="flex-[3] min-h-[150px] border-t border-[#243047] bg-[#121826] flex flex-col">
              <div className="px-3 py-1.5 border-b border-[#243047] text-[11px] font-mono text-[#94A3B8] flex items-center justify-between gap-2">
                <div className="flex items-center gap-1">
                  {attempt.round_type === "dsa" && (
                    <button
                      onClick={() => setConsoleTab("tests")}
                      className={`px-2 py-0.5 rounded ${
                        consoleTab === "tests"
                          ? "bg-[#1A2235] text-[#F1F5F9]"
                          : "hover:text-[#F1F5F9]"
                      }`}
                    >
                      Test Console
                    </button>
                  )}
                  <button
                    onClick={() => setConsoleTab("notes")}
                    className={`px-2 py-0.5 rounded ${
                      consoleTab === "notes" || attempt.round_type !== "dsa"
                        ? "bg-[#1A2235] text-[#F1F5F9]"
                        : "hover:text-[#F1F5F9]"
                    }`}
                  >
                    Notes
                  </button>
                </div>

                {attempt.round_type === "dsa" && !isReadOnly && (
                  <button
                    onClick={handleRunTests}
                    disabled={runningTests}
                    className="inline-flex items-center gap-1 bg-[#1A2235] hover:bg-[#243047] border border-[#243047] text-[#22C55E] px-2.5 py-0.5 rounded disabled:opacity-60"
                  >
                    <Play className="w-3 h-3" />
                    {runningTests ? "Running..." : "Run Public Tests"}
                  </button>
                )}
              </div>

              {attempt.round_type === "dsa" && consoleTab === "tests" ? (
                <div className="flex-1 overflow-y-auto bg-[#0B0F17] p-3 text-xs font-mono space-y-2">
                  {!testRun ? (
                    <div className="text-[#94A3B8]">
                      Click &ldquo;Run Public Tests&rdquo; to execute your code in Judge0.
                    </div>
                  ) : (
                    <>
                      <div className="flex items-center justify-between">
                        <span
                          className={
                            testRun.passed_count === testRun.total && testRun.total > 0
                              ? "text-[#22C55E]"
                              : "text-amber-300"
                          }
                        >
                          {testRun.passed_count}/{testRun.total} public tests passed
                        </span>
                        <span className="text-[#94A3B8]">mode: {testRun.mode}</span>
                      </div>
                      {testRun.note && (
                        <div className="text-amber-300/90 bg-amber-500/10 border border-amber-500/20 rounded px-2.5 py-1.5">
                          {testRun.note}
                        </div>
                      )}
                      {testRun.cases.map((tc) => (
                        <div
                          key={tc.index}
                          className="border border-[#243047] rounded p-2 bg-[#121826] space-y-1"
                        >
                          <div className="flex items-center justify-between">
                            <span className="inline-flex items-center gap-1">
                              {tc.passed ? (
                                <CheckCircle2 className="w-3.5 h-3.5 text-[#22C55E]" />
                              ) : (
                                <XCircle className="w-3.5 h-3.5 text-[#EF4444]" />
                              )}
                              Case #{tc.index}: {tc.status}
                            </span>
                            <span className="text-[#94A3B8]">{tc.time_ms} ms</span>
                          </div>
                          {tc.stderr && (
                            <div className="text-[#EF4444] whitespace-pre-wrap">
                              {tc.stderr}
                            </div>
                          )}
                          {!tc.passed && tc.stdout !== null && tc.stdout !== "" && (
                            <div className="text-[#94A3B8]">
                              Got: <span className="text-[#F1F5F9]">{tc.stdout}</span> | Expected:{" "}
                              <span className="text-[#22C55E]">{tc.expected_output}</span>
                            </div>
                          )}
                        </div>
                      ))}
                    </>
                  )}
                </div>
              ) : (
                <textarea
                  readOnly={isReadOnly}
                  value={notes}
                  onChange={(e) => {
                    setNotes(e.target.value);
                    latestDraftRef.current.notes = e.target.value;
                    scheduleAutosave();
                  }}
                  placeholder="Write time/space complexity notes, edge cases, or approach..."
                  className="flex-1 w-full resize-none bg-[#0B0F17] p-3 text-xs font-mono text-[#F1F5F9] focus:outline-none"
                />
              )}
            </div>
          </div>
        </div>
      ) : isMachineCoding ? (
        <Suspense
          fallback={
            <div className="flex-1 flex items-center justify-center gap-2 text-sm text-[#94A3B8]">
              <Loader2 className="w-4 h-4 animate-spin text-[#38BDF8]" />
              Loading Sandpack workspace...
            </div>
          }
        >
          <MachineCodingWorkspace
            promptMd={attempt.prompt_md}
            initialCodeSnapshot={isReadOnly ? code : attempt.code_snapshot || attempt.starter_code}
            isReadOnly={isReadOnly}
            screenshotB64={screenshotB64}
            onCodeSnapshotChange={(snapshot) => {
              if (snapshot === latestDraftRef.current.code) return;
              setCode(snapshot);
              latestDraftRef.current.code = snapshot;
              scheduleAutosave();
            }}
            onScreenshotChange={setScreenshotB64}
          />
        </Suspense>
      ) : isSystemDesign ? (
        <Suspense
          fallback={
            <div className="flex-1 flex items-center justify-center gap-2 text-sm text-[#94A3B8]">
              <Loader2 className="w-4 h-4 animate-spin text-[#38BDF8]" />
              Loading Excalidraw canvas...
            </div>
          }
        >
          <SystemDesignWorkspace
            ref={systemDesignRef}
            promptMd={attempt.prompt_md}
            initialCodeSnapshot={isReadOnly ? code : attempt.code_snapshot}
            notes={notes}
            isReadOnly={isReadOnly}
            onSceneChange={(sceneJson) => {
              if (sceneJson === latestDraftRef.current.code) return;
              setCode(sceneJson);
              latestDraftRef.current.code = sceneJson;
              scheduleAutosave();
            }}
            onNotesChange={(next) => {
              setNotes(next);
              latestDraftRef.current.notes = next;
              scheduleAutosave();
            }}
          />
        </Suspense>
      ) : (
        /* Behavioral STAR Workspace */
        <div className="flex-1 overflow-y-auto p-4 sm:p-8">
          <div className="max-w-3xl mx-auto space-y-6">
            <div className="bg-[#121826] border border-[#243047] rounded-xl p-6">
              <MarkdownView content={attempt.prompt_md} />
            </div>

            <div className="bg-[#121826] border border-[#243047] rounded-xl p-5 flex flex-col gap-3">
              <label className="text-xs font-semibold uppercase tracking-wider text-[#94A3B8]">
                STAR Response (Markdown)
              </label>
              <textarea
                readOnly={isReadOnly}
                rows={16}
                value={notes}
                onChange={(e) => {
                  setNotes(e.target.value);
                  latestDraftRef.current.notes = e.target.value;
                  scheduleAutosave();
                }}
                placeholder={"## Situation\n...\n\n## Task\n...\n\n## Action\n...\n\n## Result\n..."}
                className="w-full bg-[#0B0F17] border border-[#243047] rounded-lg p-4 text-sm font-mono text-[#F1F5F9] focus:outline-none focus:border-[#38BDF8]"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
