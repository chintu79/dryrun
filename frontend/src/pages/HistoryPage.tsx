import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { Clock, ExternalLink, Flame, Sparkles } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { apiFetch, ApiError } from "../lib/api";
import { formatTimer, ROUND_META, STATUS_META } from "../lib/format";
import type { HistoryItem, RoundType } from "../lib/types";

export function HistoryPage() {
  const { roomId } = useParams<{ roomId: string }>();
  const { user } = useAuth();
  const [items, setItems] = useState<HistoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!roomId) return;
    apiFetch<HistoryItem[]>(`/api/rooms/${roomId}/history`)
      .then(setItems)
      .catch((err) => {
        setError(err instanceof ApiError ? err.message : "Failed to load history");
      })
      .finally(() => setLoading(false));
  }, [roomId]);

  const roundKeys: RoundType[] = ["dsa", "machine_coding", "system_design", "behavioral"];

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 space-y-6">
      <div>
        <h1 className="text-xl font-semibold">History & XP</h1>
        <p className="text-sm text-[#94A3B8] mt-1">
          Track your attempts, duration, and per-round averages.
        </p>
      </div>

      {/* Stats Row */}
      <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
        <div className="bg-[#121826] border border-[#243047] rounded-xl p-4">
          <div className="text-xs text-[#94A3B8] flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-[#38BDF8]" />
            Total XP
          </div>
          <div className="mt-1 text-2xl font-mono font-semibold text-[#38BDF8]">
            {user?.xp_total ?? 0}
          </div>
        </div>
        <div className="bg-[#121826] border border-[#243047] rounded-xl p-4">
          <div className="text-xs text-[#94A3B8] flex items-center gap-1.5">
            <Flame className="w-3.5 h-3.5 text-amber-300" />
            Streak
          </div>
          <div className="mt-1 text-2xl font-mono font-semibold text-amber-300">
            {user?.streak_count ?? 0}d
          </div>
        </div>
        {roundKeys.map((rt) => {
          const avg = user?.round_averages?.[rt];
          return (
            <div key={rt} className="bg-[#121826] border border-[#243047] rounded-xl p-4">
              <div className="text-xs text-[#94A3B8]">{ROUND_META[rt].label}</div>
              <div className="mt-1 text-2xl font-mono font-semibold text-[#F1F5F9]">
                {avg ? `${avg.avg_score}` : "—"}
              </div>
              <div className="text-[11px] text-[#94A3B8]">
                {avg ? `${avg.count} evaluated` : "No scores yet"}
              </div>
            </div>
          );
        })}
      </div>

      {error && (
        <div className="bg-red-500/10 border border-red-500/30 text-[#EF4444] rounded-lg px-4 py-2 text-sm">
          {error}
        </div>
      )}

      {/* Attempts Table */}
      <div className="bg-[#121826] border border-[#243047] rounded-xl overflow-hidden">
        <div className="px-5 py-3 border-b border-[#243047] text-sm font-medium">
          Room Attempt Log
        </div>
        {loading ? (
          <div className="p-6 text-sm text-[#94A3B8]">Loading attempts...</div>
        ) : items.length === 0 ? (
          <div className="p-8 text-center text-sm text-[#94A3B8]">
            No attempts yet. Head to the{" "}
            <Link to={`/rooms/${roomId}`} className="text-[#38BDF8] hover:underline">
              Question Hub
            </Link>{" "}
            to start your first attempt.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-[#0B0F17] text-xs text-[#94A3B8] border-b border-[#243047]">
                <tr>
                  <th className="px-5 py-3 font-medium">Question</th>
                  <th className="px-4 py-3 font-medium">Round</th>
                  <th className="px-4 py-3 font-medium">Solver</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium">Duration</th>
                  <th className="px-4 py-3 font-medium">Score / XP</th>
                  <th className="px-4 py-3 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#243047]">
                {items.map((item) => (
                  <tr key={item.id} className="hover:bg-[#1A2235]/50">
                    <td className="px-5 py-3 font-medium text-[#F1F5F9]">
                      {item.question_title}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`text-[11px] font-medium px-2 py-0.5 rounded-full border ${
                          ROUND_META[item.round_type].badgeClass
                        }`}
                      >
                        {ROUND_META[item.round_type].label}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-[#94A3B8]">
                      {item.solver_name}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`text-[11px] px-2 py-0.5 rounded-full border ${
                          STATUS_META[item.status].className
                        }`}
                      >
                        {STATUS_META[item.status].label}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-[#94A3B8]">
                      <span className="inline-flex items-center gap-1">
                        <Clock className="w-3 h-3" />
                        {item.duration_sec !== null
                          ? formatTimer(item.duration_sec)
                          : "Active"}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs">
                      {item.overall_score !== null ? (
                        <span className="text-[#22C55E]">
                          {item.overall_score}/100 · +{item.xp_awarded ?? 0} XP
                        </span>
                      ) : (
                        <span className="text-[#94A3B8]">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Link
                        to={
                          item.status === "in_progress"
                            ? `/attempts/${item.id}`
                            : `/attempts/${item.id}/report`
                        }
                        className="inline-flex items-center gap-1 text-xs text-[#38BDF8] hover:underline"
                      >
                        {item.status === "in_progress" ? "Resume" : "Report"}
                        <ExternalLink className="w-3 h-3" />
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
