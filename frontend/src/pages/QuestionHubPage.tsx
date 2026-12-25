import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  Archive,
  ArchiveRestore,
  Check,
  Clock,
  Copy,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  Search,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { apiFetch, ApiError } from "../lib/api";
import { formatMinutes, ROUND_META, STATUS_META } from "../lib/format";
import type { Question, RoomDetail, RoundType } from "../lib/types";

const ROUND_FILTERS: Array<{ value: RoundType | "all"; label: string }> = [
  { value: "all", label: "All" },
  { value: "dsa", label: "DSA" },
  { value: "machine_coding", label: "Machine Coding" },
  { value: "system_design", label: "System Design" },
  { value: "behavioral", label: "Behavioral" },
];

type StatusFilter = "all" | "open" | "in_progress" | "completed";
type ScopeTab = "to_solve" | "authored";

export function QuestionHubPage() {
  const { roomId } = useParams<{ roomId: string }>();
  const { user } = useAuth();
  const navigate = useNavigate();

  const [room, setRoom] = useState<RoomDetail | null>(null);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);

  const [scopeTab, setScopeTab] = useState<ScopeTab>("to_solve");
  const [roundFilter, setRoundFilter] = useState<RoundType | "all">("all");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const [startingId, setStartingId] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    if (!roomId) return;
    setLoading(true);
    setError("");
    try {
      const [roomData, questionData] = await Promise.all([
        apiFetch<RoomDetail>(`/api/rooms/${roomId}`),
        apiFetch<Question[]>(
          `/api/rooms/${roomId}/questions?include_archived=${showArchived}`
        ),
      ]);
      setRoom(roomData);
      setQuestions(questionData);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load room");
    } finally {
      setLoading(false);
    }
  }, [roomId, showArchived]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const toSolveCount = useMemo(
    () => questions.filter((q) => q.created_by !== user?.id).length,
    [questions, user?.id]
  );
  const authoredCount = useMemo(
    () => questions.filter((q) => q.created_by === user?.id).length,
    [questions, user?.id]
  );

  const filteredQuestions = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return questions.filter((q) => {
      const isMine = q.created_by === user?.id;
      if (scopeTab === "to_solve" && isMine) return false;
      if (scopeTab === "authored" && !isMine) return false;
      if (roundFilter !== "all" && q.round_type !== roundFilter) return false;
      if (
        query &&
        !q.title.toLowerCase().includes(query) &&
        !q.prompt_md.toLowerCase().includes(query)
      ) {
        return false;
      }
      const relevantStatus = isMine
        ? q.partner_latest_attempt_status
        : q.my_latest_attempt_status;
      if (statusFilter === "open" && relevantStatus) return false;
      if (statusFilter === "in_progress" && relevantStatus !== "in_progress") {
        return false;
      }
      if (
        statusFilter === "completed" &&
        (!relevantStatus || relevantStatus === "in_progress")
      ) {
        return false;
      }
      return true;
    });
  }, [questions, scopeTab, user?.id, roundFilter, statusFilter, searchQuery]);

  const partner = room?.members.find((m) => m.id !== user?.id);

  async function copyInviteCode() {
    if (!room) return;
    await navigator.clipboard.writeText(room.invite_code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  async function handleStartAttempt(questionId: string) {
    setStartingId(questionId);
    try {
      const res = await apiFetch<{ id: string }>(
        `/api/questions/${questionId}/attempts/start`,
        { method: "POST" }
      );
      navigate(`/attempts/${res.id}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not start attempt");
      setStartingId(null);
    }
  }

  async function handleToggleArchive(q: Question) {
    try {
      await apiFetch(`/api/questions/${q.id}/archive`, {
        method: "POST",
        body: JSON.stringify({ is_archived: !q.is_archived }),
      });
      loadData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not update question");
    }
  }

  if (loading) {
    return (
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-10 text-sm text-[#94A3B8]">
        Loading question hub...
      </div>
    );
  }

  if (error && !room) {
    return (
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-10">
        <div className="bg-red-500/10 border border-red-500/30 text-[#EF4444] rounded-xl p-4 text-sm">
          {error}
        </div>
        <Link to="/rooms" className="inline-block mt-4 text-sm text-[#38BDF8] hover:underline">
          ← Back to Rooms
        </Link>
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6">
      {/* Top Strip */}
      <div className="bg-[#121826] border border-[#243047] rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold">{room?.name}</h1>
          <div className="mt-2 flex flex-wrap items-center gap-3 text-xs">
            <button
              onClick={copyInviteCode}
              className="inline-flex items-center gap-1.5 font-mono bg-[#0B0F17] hover:bg-[#1A2235] border border-[#243047] px-2.5 py-1 rounded text-[#38BDF8] transition-colors"
            >
              <span>{room?.invite_code}</span>
              {copied ? (
                <Check className="w-3.5 h-3.5 text-[#22C55E]" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
            </button>

            <span className="inline-flex items-center gap-1.5 text-[#94A3B8]">
              <span
                className={`w-2 h-2 rounded-full ${
                  partner ? "bg-[#22C55E]" : "bg-[#F59E0B]"
                }`}
              />
              {partner
                ? `Partner: ${partner.name}`
                : "Waiting for partner (share invite code)"}
            </span>
          </div>
        </div>

        <Link
          to={`/rooms/${roomId}/questions/new`}
          className="inline-flex items-center justify-center gap-1.5 bg-[#38BDF8] hover:bg-sky-400 text-[#0B0F17] font-semibold text-sm px-4 py-2 rounded-lg transition-colors shrink-0"
        >
          <Plus className="w-4 h-4" />
          Add Question
        </Link>
      </div>

      {error && (
        <div className="mt-4 bg-red-500/10 border border-red-500/30 text-[#EF4444] rounded-lg px-4 py-2 text-sm">
          {error}
        </div>
      )}

      {/* Primary Scope Tabs: To Solve vs Added by Me */}
      <div className="mt-5 flex items-center gap-1 border-b border-[#243047]">
        <button
          onClick={() => setScopeTab("to_solve")}
          className={`px-4 py-2.5 text-sm font-medium border-b-2 transition-colors flex items-center gap-2 ${
            scopeTab === "to_solve"
              ? "border-[#38BDF8] text-[#F1F5F9]"
              : "border-transparent text-[#94A3B8] hover:text-[#F1F5F9]"
          }`}
        >
          <span>To Solve</span>
          <span className="text-[11px] font-mono px-1.5 py-0.5 rounded-full bg-[#1A2235] text-[#94A3B8]">
            {toSolveCount}
          </span>
        </button>
        <button
          onClick={() => setScopeTab("authored")}
          className={`px-4 py-2.5 text-sm font-medium border-b-2 transition-colors flex items-center gap-2 ${
            scopeTab === "authored"
              ? "border-[#38BDF8] text-[#F1F5F9]"
              : "border-transparent text-[#94A3B8] hover:text-[#F1F5F9]"
          }`}
        >
          <span>Questions I&apos;ve Added</span>
          <span className="text-[11px] font-mono px-1.5 py-0.5 rounded-full bg-[#1A2235] text-[#94A3B8]">
            {authoredCount}
          </span>
        </button>
      </div>

      {/* Filter Bar */}
      <div className="mt-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {ROUND_FILTERS.map((f) => (
            <button
              key={f.value}
              onClick={() => setRoundFilter(f.value)}
              className={`px-3 py-1.5 rounded-full text-xs font-medium border transition-colors ${
                roundFilter === f.value
                  ? "bg-[#38BDF8]/15 text-[#38BDF8] border-[#38BDF8]/40"
                  : "bg-[#121826] text-[#94A3B8] border-[#243047] hover:text-[#F1F5F9]"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#94A3B8] pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search questions..."
              className="bg-[#121826] border border-[#243047] text-xs text-[#F1F5F9] placeholder:text-[#64748B] rounded-lg pl-8 pr-3 py-1.5 w-44 focus:outline-none focus:border-[#38BDF8]"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
            className="bg-[#121826] border border-[#243047] text-xs text-[#F1F5F9] rounded-lg px-3 py-1.5 focus:outline-none focus:border-[#38BDF8]"
          >
            <option value="all">All Statuses</option>
            <option value="open">Open (Not started)</option>
            <option value="in_progress">In Progress</option>
            <option value="completed">Submitted / Evaluated</option>
          </select>

          <label className="inline-flex items-center gap-1.5 text-xs text-[#94A3B8] bg-[#121826] border border-[#243047] px-3 py-1.5 rounded-lg cursor-pointer select-none">
            <input
              type="checkbox"
              checked={showArchived}
              onChange={(e) => setShowArchived(e.target.checked)}
              className="accent-[#38BDF8]"
            />
            Show archived
          </label>
        </div>
      </div>

      {/* Card Grid */}
      {filteredQuestions.length === 0 ? (
        <div className="mt-6 bg-[#121826] border border-dashed border-[#243047] rounded-xl p-10 text-center">
          <div className="text-sm text-[#94A3B8]">
            {scopeTab === "to_solve"
              ? "No questions from your partner to solve yet."
              : "You haven't added any questions matching these filters yet."}
          </div>
          {scopeTab === "authored" && (
            <Link
              to={`/rooms/${roomId}/questions/new`}
              className="inline-flex items-center gap-1.5 mt-4 text-sm font-medium text-[#38BDF8] hover:underline"
            >
              <Plus className="w-4 h-4" />
              Add your first question
            </Link>
          )}
        </div>
      ) : (
        <div className="mt-5 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredQuestions.map((q) => {
            const roundMeta = ROUND_META[q.round_type];
            const isMine = q.created_by === user?.id;
            const isInProgress = q.my_latest_attempt_status === "in_progress";
            const isCompleted =
              q.my_latest_attempt_status && !isInProgress;
            const authorLabel = isMine
              ? "Added by You (Interviewer)"
              : `Added by ${q.author_name || "Partner"}`;

            return (
              <div
                key={q.id}
                className={`bg-[#121826] border rounded-xl p-5 flex flex-col justify-between transition-colors ${
                  q.is_archived
                    ? "border-[#243047]/60 opacity-70"
                    : "border-[#243047] hover:border-[#38BDF8]/40"
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`text-[11px] font-medium px-2 py-0.5 rounded-full border ${roundMeta.badgeClass}`}
                    >
                      {roundMeta.label}
                    </span>
                    <span className="inline-flex items-center gap-1 text-xs font-mono text-[#94A3B8]">
                      <Clock className="w-3.5 h-3.5" />
                      {formatMinutes(q.time_limit_sec)}
                    </span>
                  </div>

                  <h3 className="mt-3 font-semibold text-base text-[#F1F5F9] line-clamp-1">
                    {q.title}
                  </h3>
                  <p className="mt-1.5 text-sm text-[#94A3B8] line-clamp-2">
                    {q.prompt_md.replace(/[#`*]/g, "")}
                  </p>

                  <div className="mt-3 flex items-center gap-2 flex-wrap">
                    <span className="text-[11px] text-[#94A3B8]">
                      {authorLabel}
                    </span>
                    {q.is_archived && (
                      <span className="text-[11px] px-1.5 py-0.5 rounded bg-slate-700/50 text-slate-300">
                        Archived
                      </span>
                    )}
                    {isMine ? (
                      q.partner_latest_attempt_status ? (
                        <span
                          className={`text-[11px] px-2 py-0.5 rounded-full border ${
                            STATUS_META[q.partner_latest_attempt_status].className
                          }`}
                        >
                          Partner: {STATUS_META[q.partner_latest_attempt_status].label}
                        </span>
                      ) : (
                        <span className="text-[11px] px-2 py-0.5 rounded-full border bg-[#1A2235] text-[#94A3B8] border-[#243047]">
                          Waiting for partner
                        </span>
                      )
                    ) : (
                      q.my_latest_attempt_status && (
                        <span
                          className={`text-[11px] px-2 py-0.5 rounded-full border ${
                            STATUS_META[q.my_latest_attempt_status].className
                          }`}
                        >
                          {STATUS_META[q.my_latest_attempt_status].label}
                        </span>
                      )
                    )}
                  </div>
                </div>

                <div className="mt-4 pt-3 border-t border-[#243047] flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1">
                    {isMine && (
                      <>
                        <Link
                          to={`/rooms/${roomId}/questions/${q.id}/edit`}
                          title="Edit question"
                          className="p-1.5 rounded-md text-[#94A3B8] hover:text-[#F1F5F9] hover:bg-[#1A2235]"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </Link>
                        <button
                          onClick={() => handleToggleArchive(q)}
                          title={q.is_archived ? "Unarchive question" : "Archive question"}
                          className="p-1.5 rounded-md text-[#94A3B8] hover:text-[#F1F5F9] hover:bg-[#1A2235]"
                        >
                          {q.is_archived ? (
                            <ArchiveRestore className="w-3.5 h-3.5" />
                          ) : (
                            <Archive className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    {isMine ? (
                      q.partner_latest_attempt_id && (
                        <Link
                          to={
                            q.partner_latest_attempt_status === "in_progress"
                              ? `/attempts/${q.partner_latest_attempt_id}`
                              : `/attempts/${q.partner_latest_attempt_id}/report`
                          }
                          className="text-xs font-medium text-[#38BDF8] hover:bg-[#38BDF8]/10 px-2.5 py-1.5 rounded-md border border-[#38BDF8]/30 transition-colors"
                        >
                          {q.partner_latest_attempt_status === "in_progress"
                            ? "View Draft"
                            : "View Report"}
                        </Link>
                      )
                    ) : (
                      <>
                        {isCompleted && q.my_latest_attempt_id && (
                          <Link
                            to={`/attempts/${q.my_latest_attempt_id}/report`}
                            className="text-xs font-medium text-[#94A3B8] hover:text-[#F1F5F9] px-2.5 py-1.5 rounded-md bg-[#1A2235] border border-[#243047]"
                          >
                            View Report
                          </Link>
                        )}
                        {!q.is_archived && (
                          <button
                            disabled={startingId === q.id}
                            onClick={() => handleStartAttempt(q.id)}
                            className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-md bg-[#38BDF8] hover:bg-sky-400 disabled:opacity-60 text-[#0B0F17] transition-colors"
                          >
                            {isInProgress ? (
                              <>
                                <Play className="w-3 h-3" />
                                Resume
                              </>
                            ) : isCompleted ? (
                              <>
                                <RotateCcw className="w-3 h-3" />
                                Retake
                              </>
                            ) : (
                              <>
                                <Play className="w-3 h-3" />
                                Start Attempt
                              </>
                            )}
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
