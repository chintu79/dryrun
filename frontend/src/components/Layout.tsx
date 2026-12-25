import { useEffect, useState } from "react";
import { Link, Outlet, useLocation, useNavigate, useParams } from "react-router-dom";
import { Flame, LogOut, Sparkles, ChevronDown } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { apiFetch } from "../lib/api";
import type { RoomSummary } from "../lib/types";

export function Layout() {
  const { user, logout } = useAuth();
  const { roomId } = useParams<{ roomId?: string }>();
  const location = useLocation();
  const navigate = useNavigate();
  const [rooms, setRooms] = useState<RoomSummary[]>([]);

  useEffect(() => {
    if (!user) return;
    apiFetch<RoomSummary[]>("/api/rooms")
      .then(setRooms)
      .catch(() => {});
  }, [user, roomId]);

  const activeRoomId = roomId || rooms[0]?.id;
  const hubPath = activeRoomId ? `/rooms/${activeRoomId}` : "/rooms";
  const historyPath = activeRoomId ? `/rooms/${activeRoomId}/history` : "/rooms";

  const isHub =
    location.pathname.startsWith("/rooms/") &&
    !location.pathname.includes("/history");
  const isHistory = location.pathname.includes("/history");
  const isInterviews = location.pathname.startsWith("/interviews");

  const initials = (user?.name || "P")
    .split(" ")
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  return (
    <div className="min-h-screen bg-[#0B0F17] text-[#F1F5F9] flex flex-col">
      <header className="h-14 shrink-0 border-b border-[#243047] bg-[#121826] px-4 sm:px-6 flex items-center justify-between gap-4">
        <div className="flex items-center gap-4 min-w-0">
          <Link
            to="/rooms"
            className="font-semibold tracking-tight text-[#38BDF8] text-lg shrink-0"
          >
            PeerPrep
          </Link>

          {rooms.length > 0 && (
            <div className="relative hidden sm:block">
              <select
                value={activeRoomId || ""}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val === "__manage__") {
                    navigate("/rooms");
                  } else {
                    navigate(`/rooms/${val}`);
                  }
                }}
                aria-label="Switch room"
                className="appearance-none bg-[#1A2235] border border-[#243047] text-sm text-[#F1F5F9] rounded-md pl-3 pr-8 py-1.5 focus:outline-none focus:border-[#38BDF8] cursor-pointer max-w-[180px] truncate"
              >
                {rooms.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
                <option value="__manage__">All Rooms / Join...</option>
              </select>
              <ChevronDown className="w-3.5 h-3.5 text-[#94A3B8] pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2" />
            </div>
          )}
        </div>

        <nav className="flex items-center gap-1 bg-[#0B0F17] border border-[#243047] rounded-lg p-1">
          <Link
            to={hubPath}
            className={`px-3 py-1 rounded-md text-xs sm:text-sm font-medium transition-colors ${
              isHub
                ? "bg-[#1A2235] text-[#F1F5F9]"
                : "text-[#94A3B8] hover:text-[#F1F5F9]"
            }`}
          >
            Question Hub
          </Link>
          <Link
            to="/interviews"
            className={`px-3 py-1 rounded-md text-xs sm:text-sm font-medium transition-colors ${
              isInterviews
                ? "bg-[#1A2235] text-[#F1F5F9]"
                : "text-[#94A3B8] hover:text-[#F1F5F9]"
            }`}
          >
            Interviews
          </Link>
          <Link
            to={historyPath}
            className={`px-3 py-1 rounded-md text-xs sm:text-sm font-medium transition-colors ${
              isHistory
                ? "bg-[#1A2235] text-[#F1F5F9]"
                : "text-[#94A3B8] hover:text-[#F1F5F9]"
            }`}
          >
            History & XP
          </Link>
        </nav>

        <div className="flex items-center gap-2.5 shrink-0">
          <div className="hidden md:flex items-center gap-1.5 text-xs font-mono bg-[#1A2235] border border-[#243047] px-2.5 py-1 rounded-full text-amber-300">
            <Flame className="w-3.5 h-3.5" />
            <span>{user?.streak_count ?? 0}d</span>
          </div>
          <div className="hidden md:flex items-center gap-1.5 text-xs font-mono bg-[#1A2235] border border-[#243047] px-2.5 py-1 rounded-full text-[#38BDF8]">
            <Sparkles className="w-3.5 h-3.5" />
            <span>{user?.xp_total ?? 0} XP</span>
          </div>
          <div
            title={user?.email}
            className="w-8 h-8 rounded-full bg-sky-500/20 border border-sky-500/40 text-sky-300 text-xs font-semibold flex items-center justify-center"
          >
            {initials}
          </div>
          <button
            onClick={() => {
              logout();
              navigate("/login");
            }}
            title="Log out"
            className="p-1.5 rounded-md text-[#94A3B8] hover:text-[#F1F5F9] hover:bg-[#1A2235] transition-colors"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </header>

      <main className="flex-1">
        <Outlet />
      </main>
    </div>
  );
}
