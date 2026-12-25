import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Calendar, Clock, Pencil, Trash2, Video } from "lucide-react";
import { apiFetch, ApiError } from "../lib/api";
import { ROUND_META } from "../lib/format";
import type { InterviewCall, Question, RoomSummary } from "../lib/types";

function defaultDateTimeLocal(): string {
  const d = new Date(Date.now() + 60 * 60 * 1000);
  d.setMinutes(Math.ceil(d.getMinutes() / 15) * 15, 0, 0);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
}

function formatCountdown(targetIso: string, nowMs: number): string {
  const diffSec = Math.floor((new Date(targetIso).getTime() - nowMs) / 1000);
  if (diffSec <= 0) return "Live now";
  const hrs = Math.floor(diffSec / 3600);
  const mins = Math.floor((diffSec % 3600) / 60);
  if (hrs >= 24) {
    const days = Math.floor(hrs / 24);
    return `in ${days}d ${hrs % 24}h`;
  }
  if (hrs > 0) return `in ${hrs}h ${mins}m`;
  return `in ${Math.max(1, mins)}m`;
}

export function InterviewsPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  const [rooms, setRooms] = useState<RoomSummary[]>([]);
  const [interviews, setInterviews] = useState<InterviewCall[]>([]);
  const [enforceJoinWindow, setEnforceJoinWindow] = useState(false);
  const [earlyJoinMin, setEarlyJoinMin] = useState(10);
  const [nowMs, setNowMs] = useState(Date.now());

  const [selectedRoomId, setSelectedRoomId] = useState(
    searchParams.get("roomId") || ""
  );
  const [roomQuestions, setRoomQuestions] = useState<Question[]>([]);
  const [title, setTitle] = useState("Live Mock Review");
  const [scheduledFor, setScheduledFor] = useState(defaultDateTimeLocal());
  const [durationMin, setDurationMin] = useState(45);
  const [questionId, setQuestionId] = useState(
    searchParams.get("questionId") || ""
  );

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [rescheduleId, setRescheduleId] = useState<string | null>(null);
  const [rescheduleAt, setRescheduleAt] = useState("");
  const [rescheduleSaving, setRescheduleSaving] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [roomsRes, interviewsRes] = await Promise.all([
        apiFetch<RoomSummary[]>("/api/rooms"),
        apiFetch<{
          interviews: InterviewCall[];
          enforce_join_window: boolean;
          early_join_minutes: number;
        }>("/api/interviews"),
      ]);
      setRooms(roomsRes);
      setInterviews(interviewsRes.interviews);
      setEnforceJoinWindow(interviewsRes.enforce_join_window);
      setEarlyJoinMin(interviewsRes.early_join_minutes);
      if (!selectedRoomId && roomsRes[0]) {
        setSelectedRoomId(roomsRes[0].id);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load interviews");
    } finally {
      setLoading(false);
    }
  }, [selectedRoomId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    if (!selectedRoomId) return;
    apiFetch<Question[]>(`/api/rooms/${selectedRoomId}/questions`)
      .then(setRoomQuestions)
      .catch(() => setRoomQuestions([]));
  }, [selectedRoomId]);

  useEffect(() => {
    const t = window.setInterval(() => setNowMs(Date.now()), 30000);
    return () => window.clearInterval(t);
  }, []);

  async function handleSchedule(e: FormEvent) {
    e.preventDefault();
    if (!selectedRoomId) {
      setError("Create or join a room first.");
      return;
    }
    setSubmitting(true);
    setError("");
    try {
      const iso = new Date(scheduledFor).toISOString();
      await apiFetch(`/api/rooms/${selectedRoomId}/interviews`, {
        method: "POST",
        body: JSON.stringify({
          title,
          scheduled_for: iso,
          duration_min: durationMin,
          question_id: questionId || null,
        }),
      });
      await loadData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to schedule call");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCancel(id: string) {
    if (!window.confirm("Cancel this scheduled interview call?")) return;
    try {
      await apiFetch(`/api/interviews/${id}`, { method: "DELETE" });
      await loadData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to cancel call");
    }
  }

  function startReschedule(call: InterviewCall) {
    const d = new Date(call.scheduled_for);
    const pad = (n: number) => String(n).padStart(2, "0");
    setRescheduleId(call.id);
    setRescheduleAt(
      `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
        d.getHours()
      )}:${pad(d.getMinutes())}`
    );
  }

  async function saveReschedule(id: string) {
    if (!rescheduleAt) return;
    setRescheduleSaving(true);
    setError("");
    try {
      await apiFetch(`/api/interviews/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ scheduled_for: new Date(rescheduleAt).toISOString() }),
      });
      setRescheduleId(null);
      await loadData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to reschedule call");
    } finally {
      setRescheduleSaving(false);
    }
  }

  const upcoming = interviews.filter((i) => i.status !== "cancelled" && i.status !== "completed");
  const past = interviews.filter((i) => i.status === "cancelled" || i.status === "completed");

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6">
      <div className="mb-6">
        <h1 className="text-xl font-semibold">Face-to-Face Interviews</h1>
        <p className="text-sm text-[#94A3B8] mt-1">
          Schedule decoupled LiveKit video calls with an optional linked question drawer.
        </p>
      </div>

      {error && (
        <div className="mb-4 bg-red-500/10 border border-red-500/30 text-[#EF4444] rounded-lg px-4 py-2 text-sm">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Upcoming & Past List (60%) */}
        <div className="lg:col-span-7 space-y-6">
          <div className="space-y-3">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-[#94A3B8]">
              Upcoming Calls ({upcoming.length})
            </h2>
            {loading ? (
              <div className="text-sm text-[#94A3B8]">Loading schedule...</div>
            ) : upcoming.length === 0 ? (
              <div className="bg-[#121826] border border-dashed border-[#243047] rounded-xl p-8 text-center text-sm text-[#94A3B8]">
                No upcoming interview calls scheduled.
              </div>
            ) : (
              upcoming.map((call) => {
                const startMs = new Date(call.scheduled_for).getTime();
                const canJoin =
                  !enforceJoinWindow ||
                  nowMs >= startMs - earlyJoinMin * 60 * 1000;
                return (
                  <div
                    key={call.id}
                    className="bg-[#121826] border border-[#243047] rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                  >
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-semibold text-[#F1F5F9]">
                          {call.title}
                        </span>
                        <span className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-sky-500/15 text-[#38BDF8] border border-sky-500/30">
                          {formatCountdown(call.scheduled_for, nowMs)}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-3 text-xs text-[#94A3B8]">
                        <span className="inline-flex items-center gap-1">
                          <Calendar className="w-3.5 h-3.5" />
                          {new Date(call.scheduled_for).toLocaleString()}
                        </span>
                        <span className="inline-flex items-center gap-1 font-mono">
                          <Clock className="w-3.5 h-3.5" />
                          {call.duration_min}m
                        </span>
                        {call.room_name && <span>{call.room_name}</span>}
                      </div>
                      {call.question_title && call.question_round_type && (
                        <div className="inline-flex items-center gap-1.5 text-[11px] text-[#94A3B8] pt-0.5">
                          <span
                            className={`px-1.5 py-0.5 rounded border ${
                              ROUND_META[call.question_round_type].badgeClass
                            }`}
                          >
                            {ROUND_META[call.question_round_type].label}
                          </span>
                          <span>{call.question_title}</span>
                        </div>
                      )}
                    </div>

                    <div className="flex flex-col items-end gap-2 shrink-0">
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() =>
                            rescheduleId === call.id
                              ? setRescheduleId(null)
                              : startReschedule(call)
                          }
                          title="Reschedule call"
                          className="p-2 rounded-lg text-[#94A3B8] hover:text-[#38BDF8] hover:bg-[#1A2235]"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => handleCancel(call.id)}
                          title="Cancel call"
                          className="p-2 rounded-lg text-[#94A3B8] hover:text-[#EF4444] hover:bg-[#1A2235]"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                        <button
                          disabled={!canJoin}
                          onClick={() => navigate(`/call/${call.id}`)}
                          className="inline-flex items-center gap-1.5 bg-[#22C55E] hover:bg-emerald-500 disabled:opacity-40 text-[#0B0F17] font-semibold text-xs px-3.5 py-2 rounded-lg transition-colors"
                        >
                          <Video className="w-3.5 h-3.5" />
                          Join Video Tunnel
                        </button>
                      </div>
                      {rescheduleId === call.id && (
                        <div className="flex items-center gap-2 bg-[#0B0F17] border border-[#243047] rounded-lg p-2">
                          <input
                            type="datetime-local"
                            value={rescheduleAt}
                            onChange={(e) => setRescheduleAt(e.target.value)}
                            className="bg-[#121826] border border-[#243047] rounded px-2 py-1 text-[11px] font-mono text-[#F1F5F9]"
                          />
                          <button
                            disabled={rescheduleSaving}
                            onClick={() => saveReschedule(call.id)}
                            className="px-2.5 py-1 rounded bg-[#38BDF8] text-[#0B0F17] text-[11px] font-semibold disabled:opacity-50"
                          >
                            {rescheduleSaving ? "Saving..." : "Save"}
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {past.length > 0 && (
            <div className="space-y-2">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-[#94A3B8]">
                Past / Cancelled ({past.length})
              </h2>
              <div className="space-y-2">
                {past.map((call) => (
                  <div
                    key={call.id}
                    className="bg-[#121826]/60 border border-[#243047] rounded-lg px-4 py-3 flex items-center justify-between text-xs text-[#94A3B8]"
                  >
                    <div>
                      <span className="font-medium text-[#F1F5F9]/80">
                        {call.title}
                      </span>{" "}
                      · {new Date(call.scheduled_for).toLocaleString()}
                    </div>
                    <span className="uppercase font-mono text-[10px]">
                      {call.status}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Right: Quick Schedule Call Card (40%) */}
        <form
          onSubmit={handleSchedule}
          className="lg:col-span-5 bg-[#121826] border border-[#243047] rounded-xl p-5 space-y-4 h-fit"
        >
          <h2 className="font-semibold text-base">Schedule Call</h2>

          <div>
            <label className="block text-xs font-medium text-[#94A3B8] mb-1.5">
              Room
            </label>
            <select
              required
              value={selectedRoomId}
              onChange={(e) => {
                setSelectedRoomId(e.target.value);
                setQuestionId("");
              }}
              className="w-full bg-[#0B0F17] border border-[#243047] rounded-lg px-3 py-2 text-sm text-[#F1F5F9] focus:outline-none focus:border-[#38BDF8]"
            >
              {rooms.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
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
              className="w-full bg-[#0B0F17] border border-[#243047] rounded-lg px-3.5 py-2 text-sm text-[#F1F5F9] focus:outline-none focus:border-[#38BDF8]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#94A3B8] mb-1.5">
                Date & Time
              </label>
              <input
                type="datetime-local"
                required
                value={scheduledFor}
                onChange={(e) => setScheduledFor(e.target.value)}
                className="w-full bg-[#0B0F17] border border-[#243047] rounded-lg px-3 py-2 text-xs font-mono text-[#F1F5F9] focus:outline-none focus:border-[#38BDF8]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#94A3B8] mb-1.5">
                Duration
              </label>
              <select
                value={durationMin}
                onChange={(e) => setDurationMin(Number(e.target.value))}
                className="w-full bg-[#0B0F17] border border-[#243047] rounded-lg px-3 py-2 text-sm text-[#F1F5F9] focus:outline-none focus:border-[#38BDF8]"
              >
                {[30, 45, 60, 90].map((m) => (
                  <option key={m} value={m}>
                    {m} minutes
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#94A3B8] mb-1.5">
              Linked Question (optional)
            </label>
            <select
              value={questionId}
              onChange={(e) => setQuestionId(e.target.value)}
              className="w-full bg-[#0B0F17] border border-[#243047] rounded-lg px-3 py-2 text-sm text-[#F1F5F9] focus:outline-none focus:border-[#38BDF8]"
            >
              <option value="">None — open discussion</option>
              {roomQuestions.map((q) => (
                <option key={q.id} value={q.id}>
                  [{ROUND_META[q.round_type].label}] {q.title}
                </option>
              ))}
            </select>
          </div>

          <button
            type="submit"
            disabled={submitting || rooms.length === 0}
            className="w-full bg-[#38BDF8] hover:bg-sky-400 disabled:opacity-60 text-[#0B0F17] font-semibold text-sm py-2.5 rounded-lg transition-colors"
          >
            {submitting ? "Scheduling..." : "Schedule Interview Call"}
          </button>
        </form>
      </div>
    </div>
  );
}
