import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { Code2, ShieldCheck, Timer, Video } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { ApiError } from "../lib/api";

export function AuthPage() {
  const { login, signup } = useAuth();
  const navigate = useNavigate();
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      if (mode === "login") {
        await login(email, password);
      } else {
        await signup(name, email, password);
      }
      navigate("/rooms");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Authentication failed");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#0B0F17] text-[#F1F5F9] flex flex-col lg:flex-row">
      <div className="hidden lg:flex lg:w-1/2 bg-[#121826] border-r border-[#243047] p-12 flex-col justify-between">
        <div>
          <div className="text-2xl font-bold tracking-tight text-[#38BDF8]">
            PeerPrep
          </div>
          <h1 className="mt-10 text-4xl font-semibold leading-tight">
            Dual-role mock interviews, without the scheduling friction.
          </h1>
          <p className="mt-4 text-[#94A3B8] text-lg max-w-md">
            Create a private 2-person room. Both members have equal permissions to
            author questions, solve with server-authoritative timers, and review
            face-to-face when ready.
          </p>

          <div className="mt-10 space-y-5 max-w-md">
            <div className="flex items-start gap-3">
              <Timer className="w-5 h-5 text-[#38BDF8] mt-0.5 shrink-0" />
              <div>
                <div className="font-medium">Server-Authoritative Timers</div>
                <div className="text-sm text-[#94A3B8]">
                  Refresh or switch tabs freely — deadlines live on the server with automatic draft saves.
                </div>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <Code2 className="w-5 h-5 text-[#38BDF8] mt-0.5 shrink-0" />
              <div>
                <div className="font-medium">All 4 Interview Rounds</div>
                <div className="text-sm text-[#94A3B8]">
                  DSA, Machine Coding, System Design, and Behavioral in one shared room.
                </div>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <Video className="w-5 h-5 text-[#38BDF8] mt-0.5 shrink-0" />
              <div>
                <div className="font-medium">Decoupled Video Tunnel</div>
                <div className="text-sm text-[#94A3B8]">
                  Solve async, then jump into a scheduled LiveKit review call (P1).
                </div>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <ShieldCheck className="w-5 h-5 text-[#22C55E] mt-0.5 shrink-0" />
              <div>
                <div className="font-medium">Private 2-Member Rooms</div>
                <div className="text-sm text-[#94A3B8]">
                  Hard-capped at 2 members with JWT auth and room-scoped access control.
                </div>
              </div>
            </div>
          </div>
        </div>
        <div className="text-xs font-mono text-[#94A3B8]">
          Seeded demo login: alex@peerprep.dev / password123
        </div>
      </div>

      <div className="flex-1 flex items-center justify-center p-6 sm:p-10">
        <div className="w-full max-w-md bg-[#121826] border border-[#243047] rounded-xl p-6 sm:p-8">
          <div className="lg:hidden text-xl font-bold text-[#38BDF8] mb-6">
            PeerPrep
          </div>

          <div className="grid grid-cols-2 bg-[#0B0F17] border border-[#243047] rounded-lg p-1 mb-6">
            <button
              type="button"
              onClick={() => {
                setMode("login");
                setError("");
              }}
              className={`py-2 text-sm font-medium rounded-md transition-colors ${
                mode === "login"
                  ? "bg-[#1A2235] text-[#F1F5F9]"
                  : "text-[#94A3B8] hover:text-[#F1F5F9]"
              }`}
            >
              Log in
            </button>
            <button
              type="button"
              onClick={() => {
                setMode("signup");
                setError("");
              }}
              className={`py-2 text-sm font-medium rounded-md transition-colors ${
                mode === "signup"
                  ? "bg-[#1A2235] text-[#F1F5F9]"
                  : "text-[#94A3B8] hover:text-[#F1F5F9]"
              }`}
            >
              Sign up
            </button>
          </div>

          <h2 className="text-xl font-semibold">
            {mode === "login" ? "Welcome back" : "Create your account"}
          </h2>
          <p className="text-sm text-[#94A3B8] mt-1">
            {mode === "login"
              ? "Sign in to access your prep rooms."
              : "Start a 2-person mock interview room in seconds."}
          </p>

          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            {mode === "signup" && (
              <div>
                <label className="block text-xs font-medium text-[#94A3B8] mb-1.5">
                  Full name
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Alex Rivera"
                  className="w-full bg-[#0B0F17] border border-[#243047] rounded-lg px-3.5 py-2.5 text-sm text-[#F1F5F9] placeholder:text-[#64748B] focus:outline-none focus:border-[#38BDF8]"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-[#94A3B8] mb-1.5">
                Email
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full bg-[#0B0F17] border border-[#243047] rounded-lg px-3.5 py-2.5 text-sm text-[#F1F5F9] placeholder:text-[#64748B] focus:outline-none focus:border-[#38BDF8]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#94A3B8] mb-1.5">
                Password
              </label>
              <input
                type="password"
                required
                minLength={mode === "signup" ? 6 : 1}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={mode === "signup" ? "At least 6 characters" : "••••••••"}
                className="w-full bg-[#0B0F17] border border-[#243047] rounded-lg px-3.5 py-2.5 text-sm text-[#F1F5F9] placeholder:text-[#64748B] focus:outline-none focus:border-[#38BDF8]"
              />
            </div>

            {error && (
              <div className="text-sm text-[#EF4444] bg-red-500/10 border border-red-500/30 rounded-lg px-3 py-2">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full bg-[#38BDF8] hover:bg-sky-400 disabled:opacity-60 text-[#0B0F17] font-semibold text-sm py-2.5 rounded-lg transition-colors"
            >
              {submitting
                ? "Please wait..."
                : mode === "login"
                ? "Log in"
                : "Create account"}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
