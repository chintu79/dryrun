import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Loader2, Plus, Sparkles, Trash2 } from "lucide-react";
import { MarkdownView } from "../components/MarkdownView";
import { apiFetch, ApiError } from "../lib/api";
import { LANGUAGE_LABELS, ROUND_META } from "../lib/format";
import type {
  Question,
  RoundType,
  SupportedLanguage,
  TestCaseItem,
} from "../lib/types";

const TIME_PRESETS = [15, 30, 45, 60, 90];

export function QuestionBuilderPage() {
  const { roomId, questionId } = useParams<{
    roomId: string;
    questionId?: string;
  }>();
  const isEdit = Boolean(questionId);
  const navigate = useNavigate();

  const [title, setTitle] = useState("");
  const [roundType, setRoundType] = useState<RoundType>("dsa");
  const [timeLimitMin, setTimeLimitMin] = useState(45);
  const [language, setLanguage] = useState<SupportedLanguage>("python");
  const [promptMd, setPromptMd] = useState("");
  const [starterCode, setStarterCode] = useState("");
  const [rubricNotes, setRubricNotes] = useState("");
  const [testCases, setTestCases] = useState<TestCaseItem[]>([]);
  const [loading, setLoading] = useState(isEdit);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [aiInstructions, setAiInstructions] = useState("");
  const [aiBusy, setAiBusy] = useState<"description" | "starter_code" | "test_cases" | "all" | null>(null);
  const [aiNotice, setAiNotice] = useState("");

  useEffect(() => {
    if (!questionId) return;
    apiFetch<Question>(`/api/questions/${questionId}`)
      .then((q) => {
        setTitle(q.title);
        setRoundType(q.round_type);
        setTimeLimitMin(Math.max(1, Math.round(q.time_limit_sec / 60)));
        setLanguage(q.language);
        setPromptMd(q.prompt_md);
        setStarterCode(q.starter_code);
        setRubricNotes(q.rubric_notes);
        setTestCases(Array.isArray(q.test_cases_json) ? q.test_cases_json : []);
      })
      .catch((err) => {
        setError(err instanceof ApiError ? err.message : "Failed to load question");
      })
      .finally(() => setLoading(false));
  }, [questionId]);

  function addTestCase() {
    setTestCases((prev) => [
      ...prev,
      { input: "", expected_output: "", is_hidden: false },
    ]);
  }

  function updateTestCase(idx: number, patch: Partial<TestCaseItem>) {
    setTestCases((prev) =>
      prev.map((tc, i) => (i === idx ? { ...tc, ...patch } : tc))
    );
  }

  function removeTestCase(idx: number) {
    setTestCases((prev) => prev.filter((_, i) => i !== idx));
  }

  async function runAiAssist(
    target: "description" | "starter_code" | "test_cases" | "all"
  ) {
    setAiBusy(target);
    setError("");
    setAiNotice("");
    try {
      const res = await apiFetch<{
        model_name: string;
        prompt_md?: string;
        starter_code?: string;
        rubric_notes?: string;
        test_cases_json?: TestCaseItem[];
      }>("/api/ai/questions/assist", {
        method: "POST",
        body: JSON.stringify({
          target,
          round_type: roundType,
          title,
          language,
          prompt_md: promptMd,
          starter_code: starterCode,
          test_cases_json: testCases,
          instructions: aiInstructions,
        }),
      });
      if (typeof res.prompt_md === "string") setPromptMd(res.prompt_md);
      if (typeof res.starter_code === "string") setStarterCode(res.starter_code);
      if (typeof res.rubric_notes === "string") setRubricNotes(res.rubric_notes);
      if (Array.isArray(res.test_cases_json)) setTestCases(res.test_cases_json);
      setAiNotice(`Updated by ${res.model_name}. Review before saving.`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "AI assist failed");
    } finally {
      setAiBusy(null);
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!roomId) return;
    setError("");
    setSaving(true);
    const payload = {
      title,
      round_type: roundType,
      time_limit_sec: Math.max(60, Math.round(timeLimitMin * 60)),
      language,
      prompt_md: promptMd,
      starter_code: starterCode,
      rubric_notes: rubricNotes,
      test_cases_json: roundType === "dsa" ? testCases : [],
    };
    try {
      if (isEdit && questionId) {
        await apiFetch(`/api/questions/${questionId}`, {
          method: "PATCH",
          body: JSON.stringify(payload),
        });
      } else {
        await apiFetch(`/api/rooms/${roomId}/questions`, {
          method: "POST",
          body: JSON.stringify(payload),
        });
      }
      navigate(`/rooms/${roomId}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to save question");
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10 text-sm text-[#94A3B8]">
        Loading question...
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6">
      <div className="flex items-center justify-between gap-4 mb-5">
        <div>
          <Link
            to={`/rooms/${roomId}`}
            className="inline-flex items-center gap-1.5 text-xs text-[#94A3B8] hover:text-[#F1F5F9] mb-1"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to Question Hub
          </Link>
          <h1 className="text-xl font-semibold">
            {isEdit ? "Edit Question" : "Add New Question"}
          </h1>
        </div>
      </div>

      <form
        onSubmit={handleSubmit}
        className="grid grid-cols-1 lg:grid-cols-2 gap-6"
      >
        {/* Left: Form */}
        <div className="bg-[#121826] border border-[#243047] rounded-xl p-5 space-y-4">
          {/* AI Assist Bar */}
          <div className="bg-[#0B0F17] border border-sky-500/30 rounded-lg p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#38BDF8]">
                <Sparkles className="w-3.5 h-3.5" />
                AI Question Assistant
              </div>
              <button
                type="button"
                disabled={aiBusy !== null}
                onClick={() => runAiAssist("all")}
                className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1 rounded-md bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/40 text-[#38BDF8] disabled:opacity-50"
              >
                {aiBusy === "all" ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <Sparkles className="w-3 h-3" />
                )}
                {aiBusy === "all" ? "Generating..." : "Generate All"}
              </button>
            </div>
            <input
              type="text"
              value={aiInstructions}
              onChange={(e) => setAiInstructions(e.target.value)}
              placeholder="Optional instructions (e.g. Medium difficulty, focus on hash map O(n) solution)"
              className="w-full bg-[#121826] border border-[#243047] rounded px-3 py-1.5 text-xs text-[#F1F5F9] placeholder:text-[#64748B] focus:outline-none focus:border-[#38BDF8]"
            />
            {aiNotice && (
              <div className="text-[11px] text-emerald-300">{aiNotice}</div>
            )}
          </div>

          <div>
            <label className="block text-xs font-medium text-[#94A3B8] mb-1.5">
              Title
            </label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. LRU Cache Implementation"
              className="w-full bg-[#0B0F17] border border-[#243047] rounded-lg px-3.5 py-2 text-sm text-[#F1F5F9] focus:outline-none focus:border-[#38BDF8]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#94A3B8] mb-1.5">
                Round Type
              </label>
              <select
                value={roundType}
                onChange={(e) => setRoundType(e.target.value as RoundType)}
                className="w-full bg-[#0B0F17] border border-[#243047] rounded-lg px-3 py-2 text-sm text-[#F1F5F9] focus:outline-none focus:border-[#38BDF8]"
              >
                {(Object.keys(ROUND_META) as RoundType[]).map((rt) => (
                  <option key={rt} value={rt}>
                    {ROUND_META[rt].label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#94A3B8] mb-1.5">
                Time Limit (minutes)
              </label>
              <div className="flex items-center gap-1.5 flex-wrap">
                {TIME_PRESETS.map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setTimeLimitMin(m)}
                    className={`px-2 py-1.5 rounded text-xs font-mono border ${
                      timeLimitMin === m
                        ? "bg-[#38BDF8]/15 text-[#38BDF8] border-[#38BDF8]/40"
                        : "bg-[#0B0F17] text-[#94A3B8] border-[#243047]"
                    }`}
                  >
                    {m}m
                  </button>
                ))}
                <input
                  type="number"
                  min={1}
                  max={240}
                  value={timeLimitMin}
                  onChange={(e) => setTimeLimitMin(Number(e.target.value) || 1)}
                  className="w-16 bg-[#0B0F17] border border-[#243047] rounded px-2 py-1 text-xs font-mono text-[#F1F5F9] focus:outline-none focus:border-[#38BDF8]"
                />
              </div>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-medium text-[#94A3B8]">
                Prompt (Markdown)
              </label>
              <button
                type="button"
                disabled={aiBusy !== null}
                onClick={() => runAiAssist("description")}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-[#38BDF8] hover:underline disabled:opacity-50"
              >
                {aiBusy === "description" ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <Sparkles className="w-3 h-3" />
                )}
                {promptMd.trim() ? "AI Enhance" : "AI Write"}
              </button>
            </div>
            <textarea
              required
              rows={8}
              value={promptMd}
              onChange={(e) => setPromptMd(e.target.value)}
              placeholder="Describe the problem statement, constraints, and examples..."
              className="w-full font-mono text-xs bg-[#0B0F17] border border-[#243047] rounded-lg px-3.5 py-2.5 text-[#F1F5F9] focus:outline-none focus:border-[#38BDF8]"
            />
          </div>

          {(roundType === "dsa" || roundType === "machine_coding") && (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-medium text-[#94A3B8]">
                  Starter Code (optional)
                </label>
                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    disabled={aiBusy !== null}
                    onClick={() => runAiAssist("starter_code")}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[#38BDF8] hover:underline disabled:opacity-50"
                  >
                    {aiBusy === "starter_code" ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <Sparkles className="w-3 h-3" />
                    )}
                    {starterCode.trim() ? "AI Enhance" : "AI Write"}
                  </button>
                  <select
                  value={language}
                  onChange={(e) =>
                    setLanguage(e.target.value as SupportedLanguage)
                  }
                  className="bg-[#0B0F17] border border-[#243047] rounded px-2 py-1 text-xs text-[#F1F5F9] focus:outline-none focus:border-[#38BDF8]"
                >
                  {(Object.keys(LANGUAGE_LABELS) as SupportedLanguage[]).map(
                    (lang) => (
                      <option key={lang} value={lang}>
                        {LANGUAGE_LABELS[lang]}
                      </option>
                    )
                  )}
                </select>
                </div>
              </div>
              <textarea
                rows={5}
                value={starterCode}
                onChange={(e) => setStarterCode(e.target.value)}
                placeholder="// Optional starter template"
                className="w-full font-mono text-xs bg-[#0B0F17] border border-[#243047] rounded-lg px-3.5 py-2.5 text-[#F1F5F9] focus:outline-none focus:border-[#38BDF8]"
              />
            </div>
          )}

          {roundType === "dsa" && (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-medium text-[#94A3B8]">
                  Test Cases (stdin / stdout)
                </label>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    disabled={aiBusy !== null}
                    onClick={() => runAiAssist("test_cases")}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[#38BDF8] hover:underline disabled:opacity-50"
                  >
                    {aiBusy === "test_cases" ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <Sparkles className="w-3 h-3" />
                    )}
                    AI Generate
                  </button>
                  <button
                    type="button"
                    onClick={addTestCase}
                    className="inline-flex items-center gap-1 text-xs text-[#38BDF8] hover:underline"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add test case
                  </button>
                </div>
              </div>
              {testCases.map((tc, idx) => (
                <div
                  key={idx}
                  className="bg-[#0B0F17] border border-[#243047] rounded-lg p-3 space-y-2"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-mono text-[#94A3B8]">
                      Case #{idx + 1}
                    </span>
                    <div className="flex items-center gap-3">
                      <label className="inline-flex items-center gap-1 text-[11px] text-[#94A3B8] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={tc.is_hidden}
                          onChange={(e) =>
                            updateTestCase(idx, { is_hidden: e.target.checked })
                          }
                          className="accent-[#38BDF8]"
                        />
                        Hidden
                      </label>
                      <button
                        type="button"
                        onClick={() => removeTestCase(idx)}
                        className="text-[#94A3B8] hover:text-[#EF4444]"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <textarea
                      rows={2}
                      value={tc.input}
                      onChange={(e) =>
                        updateTestCase(idx, { input: e.target.value })
                      }
                      placeholder="stdin"
                      className="font-mono text-xs bg-[#121826] border border-[#243047] rounded px-2.5 py-1.5 text-[#F1F5F9]"
                    />
                    <textarea
                      rows={2}
                      value={tc.expected_output}
                      onChange={(e) =>
                        updateTestCase(idx, { expected_output: e.target.value })
                      }
                      placeholder="expected stdout"
                      className="font-mono text-xs bg-[#121826] border border-[#243047] rounded px-2.5 py-1.5 text-[#F1F5F9]"
                    />
                  </div>
                </div>
              ))}
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-[#94A3B8] mb-1.5">
              Rubric Hints for AI Evaluator (optional)
            </label>
            <textarea
              rows={2}
              value={rubricNotes}
              onChange={(e) => setRubricNotes(e.target.value)}
              placeholder="e.g. Check O(n) complexity, edge cases for empty input..."
              className="w-full text-xs bg-[#0B0F17] border border-[#243047] rounded-lg px-3.5 py-2 text-[#F1F5F9] focus:outline-none focus:border-[#38BDF8]"
            />
          </div>

          {error && (
            <div className="text-sm text-[#EF4444] bg-red-500/10 border border-red-500/30 rounded-lg px-3 py-2">
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-3 pt-2">
            <Link
              to={`/rooms/${roomId}`}
              className="text-sm text-[#94A3B8] hover:text-[#F1F5F9] px-3 py-2"
            >
              Cancel
            </Link>
            <button
              type="submit"
              disabled={saving}
              className="bg-[#38BDF8] hover:bg-sky-400 disabled:opacity-60 text-[#0B0F17] font-semibold text-sm px-5 py-2 rounded-lg transition-colors"
            >
              {saving
                ? "Saving..."
                : isEdit
                ? "Save Changes"
                : "Create Question"}
            </button>
          </div>
        </div>

        {/* Right: Live Preview */}
        <div className="bg-[#121826] border border-[#243047] rounded-xl p-5 flex flex-col">
          <div className="text-xs font-medium text-[#94A3B8] uppercase tracking-wider mb-3">
            Live Markdown Preview
          </div>
          <div className="flex items-center gap-2 mb-3">
            <span
              className={`text-[11px] font-medium px-2 py-0.5 rounded-full border ${ROUND_META[roundType].badgeClass}`}
            >
              {ROUND_META[roundType].label}
            </span>
            <span className="text-xs font-mono text-[#94A3B8]">
              {timeLimitMin}m limit
            </span>
          </div>
          <h2 className="text-xl font-semibold text-[#F1F5F9] mb-4">
            {title || "Untitled Question"}
          </h2>
          <div className="flex-1 bg-[#0B0F17] border border-[#243047] rounded-lg p-4 overflow-y-auto">
            <MarkdownView content={promptMd} />
          </div>
        </div>
      </form>
    </div>
  );
}
