import { useEffect, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowRight, KeyRound, Plus, Users } from "lucide-react";
import { apiFetch, ApiError } from "../lib/api";
import type { RoomSummary } from "../lib/types";

export function RoomsPage() {
  const navigate = useNavigate();
  const [rooms, setRooms] = useState<RoomSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [roomName, setRoomName] = useState("");
  const [inviteCode, setInviteCode] = useState("");
  const [createError, setCreateError] = useState("");
  const [joinError, setJoinError] = useState("");
  const [busy, setBusy] = useState<"create" | "join" | null>(null);

  async function loadRooms() {
    try {
      const data = await apiFetch<RoomSummary[]>("/api/rooms");
      setRooms(data);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadRooms();
  }, []);

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    setCreateError("");
    setBusy("create");
    try {
      const room = await apiFetch<RoomSummary>("/api/rooms", {
        method: "POST",
        body: JSON.stringify({ name: roomName }),
      });
      navigate(`/rooms/${room.id}`);
    } catch (err) {
      setCreateError(err instanceof ApiError ? err.message : "Failed to create room");
    } finally {
      setBusy(null);
    }
  }

  async function handleJoin(e: FormEvent) {
    e.preventDefault();
    setJoinError("");
    setBusy("join");
    try {
      const room = await apiFetch<{ id: string }>("/api/rooms/join", {
        method: "POST",
        body: JSON.stringify({ invite_code: inviteCode }),
      });
      navigate(`/rooms/${room.id}`);
    } catch (err) {
      setJoinError(err instanceof ApiError ? err.message : "Failed to join room");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8">
      <div>
        <h1 className="text-2xl font-semibold">Your Prep Rooms</h1>
        <p className="text-sm text-[#94A3B8] mt-1">
          Each room is capped at 2 members with equal permissions to add, edit, archive, and solve questions.
        </p>
      </div>

      <div className="mt-6 grid grid-cols-1 md:grid-cols-2 gap-4">
        <form
          onSubmit={handleCreate}
          className="bg-[#121826] border border-[#243047] rounded-xl p-5 space-y-3"
        >
          <div className="flex items-center gap-2 font-medium">
            <Plus className="w-4 h-4 text-[#38BDF8]" />
            <span>Create a new room</span>
          </div>
          <input
            type="text"
            required
            value={roomName}
            onChange={(e) => setRoomName(e.target.value)}
            placeholder="e.g. FAANG Prep Spring"
            className="w-full bg-[#0B0F17] border border-[#243047] rounded-lg px-3.5 py-2 text-sm text-[#F1F5F9] placeholder:text-[#64748B] focus:outline-none focus:border-[#38BDF8]"
          />
          {createError && (
            <div className="text-xs text-[#EF4444]">{createError}</div>
          )}
          <button
            type="submit"
            disabled={busy === "create"}
            className="bg-[#38BDF8] hover:bg-sky-400 disabled:opacity-60 text-[#0B0F17] font-semibold text-sm px-4 py-2 rounded-lg transition-colors"
          >
            {busy === "create" ? "Creating..." : "Create Room"}
          </button>
        </form>

        <form
          onSubmit={handleJoin}
          className="bg-[#121826] border border-[#243047] rounded-xl p-5 space-y-3"
        >
          <div className="flex items-center gap-2 font-medium">
            <KeyRound className="w-4 h-4 text-[#22C55E]" />
            <span>Join with invite code</span>
          </div>
          <input
            type="text"
            required
            value={inviteCode}
            onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
            placeholder="8-CHAR CODE (e.g. DEMO2026)"
            className="w-full font-mono uppercase bg-[#0B0F17] border border-[#243047] rounded-lg px-3.5 py-2 text-sm text-[#F1F5F9] placeholder:text-[#64748B] focus:outline-none focus:border-[#38BDF8]"
          />
          {joinError && <div className="text-xs text-[#EF4444]">{joinError}</div>}
          <button
            type="submit"
            disabled={busy === "join"}
            className="bg-[#1A2235] hover:bg-[#243047] border border-[#243047] disabled:opacity-60 text-[#F1F5F9] font-medium text-sm px-4 py-2 rounded-lg transition-colors"
          >
            {busy === "join" ? "Joining..." : "Join Room"}
          </button>
        </form>
      </div>

      <div className="mt-8">
        <h2 className="text-sm font-medium text-[#94A3B8] uppercase tracking-wider mb-3">
          Joined Rooms
        </h2>
        {loading ? (
          <div className="text-sm text-[#94A3B8]">Loading rooms...</div>
        ) : rooms.length === 0 ? (
          <div className="bg-[#121826] border border-dashed border-[#243047] rounded-xl p-8 text-center text-sm text-[#94A3B8]">
            You haven&apos;t joined any rooms yet. Create one above or enter your partner&apos;s invite code.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {rooms.map((room) => (
              <button
                key={room.id}
                onClick={() => navigate(`/rooms/${room.id}`)}
                className="text-left bg-[#121826] hover:bg-[#1A2235] border border-[#243047] rounded-xl p-5 transition-colors group"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="font-semibold text-base text-[#F1F5F9]">
                      {room.name}
                    </div>
                    <div className="mt-1 flex items-center gap-3 text-xs text-[#94A3B8]">
                      <span className="inline-flex items-center gap-1">
                        <Users className="w-3.5 h-3.5" />
                        {room.member_count}/2 members
                      </span>
                      <span>{room.question_count} active questions</span>
                    </div>
                  </div>
                  <ArrowRight className="w-4 h-4 text-[#94A3B8] group-hover:text-[#38BDF8] transition-colors mt-1" />
                </div>
                <div className="mt-4 inline-flex items-center gap-2 text-xs font-mono bg-[#0B0F17] border border-[#243047] px-2.5 py-1 rounded text-[#38BDF8]">
                  CODE: {room.invite_code}
                </div>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
