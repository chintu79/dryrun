import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  AlertTriangle,
  ArrowLeft,
  CalendarPlus,
  CheckCircle2,
  Clock,
  Loader2,
  RefreshCw,
  Sparkles,
  XCircle,
} from "lucide-react";
import { MarkdownView } from "../components/MarkdownView";
import { useAuth } from "../context/AuthContext";
import { apiFetch, ApiError } from "../lib/api";
import { formatTimer, ROUND_META } from "../lib/format";
import type { EvaluationResponse } from "../lib/types";

function RadialScore({ score }: { score: number }) {
  const radius = 44;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference * (1 - Math.max(0, Math.min(100, score)) / 100);
  const stroke =
    score >= 80 ? "#22C55E" : score >= 55 ? "#38BDF8" : score >= 35 ? "#F59E0B" : "#EF4444";

  return (
    <div className="relative w-28 h-28 flex items-center justify-center shrink-0">
      <svg className="w-full h-full -rotate-90" viewBox="0 0 100 100">
        <circle
          cx="50"
          cy="50"
          r={radius}
          fill="none"
          stroke="#243047"
          strokeWidth="8"
        />
        <circle
          cx="50"
          cy="50"
          r={radius}
          fill="none"
          stroke={stroke}
          strokeWidth="8"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-2xl font-mono font-bold text-[#F1F5F9]">
          {score}
        </span>
        <span className="text-[10px] text-[#94A3B8]">/ 100</span>
      </div>
    </div>
  );
}

export function EvaluationReportPage() {
  const { attemptId } = useParams<{ attemptId: string }>();
  const { refreshUser } = useAuth();
  const navigate = useNavigate();

  const [data, setData] = useState<EvaluationResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [retrying, setRetrying] = useState(false);

  const fetchReport = useCallback(async () => {
    if (!attemptId) return;
    try {
      const res = await apiFetch<EvaluationResponse>(
        `/api/attempts/${attemptId}/evaluation`
      );
      setData(res);
      if (res.attempt_status === "evaluated") {
        refreshUser();
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load report");
    } finally {
      setLoading(false);
    }
  }, [attemptId, refreshUser]);

  useEffect(() => {
    fetchReport();
  }, [fetchReport]);

  // Poll while evaluation is in flight
  useEffect(() => {
    if (
      !data ||
      (data.attempt_status !== "submitted" &&
        data.attempt_status !== "evaluating")
    ) {
      return;
    }
    const timer = window.setInterval(fetchReport, 2500);
    return () => window.clearInterval(timer);
  }, [data, fetchReport]);

  async function handleRetry() {
    if (!attemptId) return;
    setRetrying(true);
    setError("");
    try {
      await apiFetch(`/api/attempts/${attemptId}/evaluate`, { method: "POST" });
      await fetchReport();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Retry failed");
    } finally {
      setRetrying(false);
    }
  }

  if (loading) {
    return (
      <div className="max-w-4xl mx-auto px-4 sm:px-6 py-12 text-sm text-[#94A3B8] flex items-center gap-2">
        <Loader2 className="w-4 h-4 animate-spin text-[#38BDF8]" />
        Loading evaluation report...
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="max-w-4xl mx-auto px-4 sm:px-6 py-12">
        <div className="bg-red-500/10 border border-red-500/30 text-[#EF4444] rounded-xl p-4 text-sm">
          {error}
        </div>
      </div>
    );
  }

  if (!data) return null;
  const { attempt, evaluation, attempt_status } = data;
  const roundMeta = ROUND_META[attempt.round_type];
  const testResults = attempt.test_results_json;

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link
            to={`/rooms/${attempt.room_id}`}
            className="inline-flex items-center gap-1.5 text-xs text-[#94A3B8] hover:text-[#F1F5F9] mb-1"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to Question Hub
          </Link>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="text-xl font-semibold">{attempt.question_title}</h1>
            <span
              className={`text-[11px] font-medium px-2 py-0.5 rounded-full border ${roundMeta.badgeClass}`}
            >
              {roundMeta.label}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Link
            to={`/attempts/${attempt.id}`}
            className="text-xs font-medium px-3 py-2 rounded-lg bg-[#1A2235] border border-[#243047] text-[#F1F5F9] hover:bg-[#243047]"
          >
            View Submission
          </Link>
          <button
            onClick={() =>
              navigate(
                `/interviews?roomId=${attempt.room_id}&questionId=${attempt.question_id}`
              )
            }
            className="inline-flex items-center gap-1.5 text-xs font-semibold px-3.5 py-2 rounded-lg bg-[#38BDF8] hover:bg-sky-400 text-[#0B0F17]"
          >
            <CalendarPlus className="w-3.5 h-3.5" />
            Schedule Live Review Call
          </button>
        </div>
      </div>

      {/* Pending / Evaluating State */}
      {(attempt_status === "submitted" || attempt_status === "evaluating") && (
        <div className="bg-[#121826] border border-[#243047] rounded-xl p-10 text-center space-y-3">
          <Loader2 className="w-8 h-8 animate-spin text-[#38BDF8] mx-auto" />
          <div className="text-base font-medium">
            {attempt_status === "evaluating"
              ? "Evaluating your submission..."
              : "Queued for evaluation..."}
          </div>
          <p className="text-xs text-[#94A3B8]">
            This page automatically updates as soon as rubric scoring completes.
          </p>
        </div>
      )}

      {/* Failed State */}
      {attempt_status === "evaluation_failed" && (
        <div className="bg-red-500/10 border border-red-500/30 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 font-semibold text-red-300">
              <AlertTriangle className="w-4 h-4" />
              Evaluation failed after retries ({attempt.eval_retry_count} attempts)
            </div>
            <div className="text-xs text-red-200/80 font-mono">
              {attempt.eval_last_error || "Unknown evaluator error"}
            </div>
          </div>
          <button
            onClick={handleRetry}
            disabled={retrying}
            className="inline-flex items-center gap-1.5 bg-[#EF4444] hover:bg-red-500 disabled:opacity-60 text-white text-xs font-semibold px-4 py-2 rounded-lg shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${retrying ? "animate-spin" : ""}`} />
            Retry Evaluation
          </button>
        </div>
      )}

      {/* Evaluated Hero Row */}
      {evaluation && (
        <>
          <div className="bg-[#121826] border border-[#243047] rounded-xl p-6 flex flex-col sm:flex-row items-center gap-6">
            <RadialScore score={evaluation.overall_score} />
            <div className="flex-1 text-center sm:text-left space-y-2">
              <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2">
                <span className="inline-flex items-center gap-1.5 text-sm font-mono font-semibold px-3 py-1 rounded-full bg-emerald-500/15 text-[#22C55E] border border-emerald-500/30">
                  <Sparkles className="w-3.5 h-3.5" />
                  +{evaluation.xp_awarded} XP
                </span>
                <span className="inline-flex items-center gap-1.5 text-xs font-mono px-2.5 py-1 rounded-full bg-[#1A2235] border border-[#243047] text-[#94A3B8]">
                  <Clock className="w-3 h-3" />
                  {formatTimer(attempt.duration_sec ?? 0)}
                </span>
                {attempt.late_submission && (
                  <span className="text-xs px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30">
                    Late Submission
                  </span>
                )}
              </div>
              <div className="text-xs font-mono text-[#94A3B8]">
                Evaluated by <span className="text-[#F1F5F9]">{evaluation.model_name}</span>
              </div>
            </div>
          </div>

          {/* Rubric Score Bars */}
          <div className="bg-[#121826] border border-[#243047] rounded-xl p-6 space-y-4">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-[#94A3B8]">
              Rubric Breakdown
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {Object.entries(evaluation.rubric_scores_json || {}).map(
                ([label, value]) => {
                  const pct = Math.max(0, Math.min(100, Number(value) || 0));
                  const barColor =
                    pct >= 80
                      ? "bg-[#22C55E]"
                      : pct >= 55
                      ? "bg-[#38BDF8]"
                      : "bg-[#F59E0B]";
                  return (
                    <div key={label} className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-[#F1F5F9] font-medium">{label}</span>
                        <span className="font-mono text-[#94A3B8]">{pct}/100</span>
                      </div>
                      <div className="h-2 rounded-full bg-[#0B0F17] border border-[#243047] overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all ${barColor}`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                }
              )}
            </div>
          </div>

          {/* Feedback Markdown */}
          <div className="bg-[#121826] border border-[#243047] rounded-xl p-6">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-[#94A3B8] mb-3">
              Feedback
            </h2>
            <MarkdownView content={evaluation.feedback_md} />
          </div>
        </>
      )}

      {/* Artifact Review (Diagram / Screenshot / Code / Notes) */}
      {(attempt.diagram_png_b64 || attempt.ui_screenshot_b64) && (
        <div className="bg-[#121826] border border-[#243047] rounded-xl p-6 space-y-3">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-[#94A3B8]">
            {attempt.diagram_png_b64 ? "Exported System Design Diagram" : "Submitted UI Screenshot"}
          </h2>
          <div className="bg-[#0B0F17] border border-[#243047] rounded-lg p-3 overflow-hidden">
            <img
              src={`data:image/png;base64,${attempt.diagram_png_b64 || attempt.ui_screenshot_b64}`}
              alt="Submission visual artifact"
              className="max-h-[480px] mx-auto rounded"
            />
          </div>
        </div>
      )}

      {attempt.round_type !== "system_design" && attempt.code_snapshot?.trim() && (
        <div className="bg-[#121826] border border-[#243047] rounded-xl overflow-hidden">
          <div className="px-5 py-3 border-b border-[#243047] text-sm font-semibold">
            Submitted Code Snapshot
          </div>
          {attempt.round_type === "machine_coding" && attempt.code_snapshot.trim().startsWith("{") ? (
            <div className="divide-y divide-[#243047]">
              {Object.entries(
                (() => {
                  try {
                    return JSON.parse(attempt.code_snapshot) as Record<string, string>;
                  } catch {
                    return { "/App.tsx": attempt.code_snapshot };
                  }
                })()
              ).map(([filePath, content]) => (
                <div key={filePath} className="bg-[#0B0F17]">
                  <div className="px-5 py-1.5 text-[11px] font-mono text-[#38BDF8] bg-[#121826]/70 border-b border-[#243047]">
                    {filePath}
                  </div>
                  <pre className="px-5 py-3 text-xs font-mono text-[#F1F5F9] overflow-x-auto max-h-80">
                    {String(content)}
                  </pre>
                </div>
              ))}
            </div>
          ) : (
            <pre className="bg-[#0B0F17] px-5 py-4 text-xs font-mono text-[#F1F5F9] overflow-x-auto max-h-96">
              {attempt.code_snapshot}
            </pre>
          )}
        </div>
      )}

      {attempt.notes_md?.trim() && (
        <div className="bg-[#121826] border border-[#243047] rounded-xl p-6 space-y-3">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-[#94A3B8]">
            {attempt.round_type === "behavioral" ? "Submitted STAR Response" : "Submitted Notes"}
          </h2>
          <MarkdownView content={attempt.notes_md} />
        </div>
      )}

      {/* Test Results Table (DSA) */}
      {testResults && testResults.cases && testResults.cases.length > 0 && (
        <div className="bg-[#121826] border border-[#243047] rounded-xl overflow-hidden">
          <div className="px-5 py-3 border-b border-[#243047] flex items-center justify-between gap-3">
            <h2 className="text-sm font-semibold">
              Test Cases ({testResults.passed_count}/{testResults.total} passed)
            </h2>
            <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-[#1A2235] border border-[#243047] text-[#94A3B8]">
              mode: {testResults.mode}
            </span>
          </div>
          {testResults.note && (
            <div className="px-5 py-2 text-xs text-amber-300 bg-amber-500/10 border-b border-amber-500/20">
              {testResults.note}
            </div>
          )}
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#0B0F17] text-[#94A3B8] border-b border-[#243047]">
                <tr>
                  <th className="px-5 py-2.5">Case</th>
                  <th className="px-4 py-2.5">Visibility</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5">Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#243047]">
                {testResults.cases.map((tc) => (
                  <tr key={tc.index}>
                    <td className="px-5 py-2.5 font-mono">#{tc.index}</td>
                    <td className="px-4 py-2.5 text-[#94A3B8]">
                      {tc.is_hidden ? "Hidden" : "Public"}
                    </td>
                    <td className="px-4 py-2.5">
                      <span
                        className={`inline-flex items-center gap-1 ${
                          tc.passed ? "text-[#22C55E]" : "text-[#EF4444]"
                        }`}
                      >
                        {tc.passed ? (
                          <CheckCircle2 className="w-3.5 h-3.5" />
                        ) : (
                          <XCircle className="w-3.5 h-3.5" />
                        )}
                        {tc.status}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 font-mono text-[#94A3B8]">
                      {tc.time_ms} ms
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
