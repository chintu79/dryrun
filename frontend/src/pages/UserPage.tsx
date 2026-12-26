import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  CheckCircle2,
  Clock,
  ExternalLink,
  Eye,
  EyeOff,
  Flame,
  History,
  KeyRound,
  Loader2,
  RotateCcw,
  Save,
  Sparkles,
  Zap,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { apiFetch, ApiError } from "../lib/api";
import { formatTimer, ROUND_META, STATUS_META } from "../lib/format";
import type { HistoryItem, RoundType, UserAiSettings } from "../lib/types";

type UserTab = "history" | "ai";

const PROVIDER_PRESETS: Array<{
  label: string;
  base: string;
  model: string;
}> = [
  {
    label: "NVIDIA NIM",
    base: "https://integrate.api.nvidia.com/v1",
    model: "thinkingmachines/inkling-2-mini",
  },
  {
    label: "OpenRouter",
    base: "https://openrouter.ai/api/v1",
    model: "openai/gpt-4o-mini",
  },
  {
    label: "Groq",
    base: "https://api.groq.com/openai/v1",
    model: "llama-3.3-70b-versatile",
  },
  {
    label: "OpenAI",
    base: "https://api.openai.com/v1",
    model: "gpt-4o-mini",
  },
  {
    label: "Gemini (OpenAI-compat)",
    base: "https://generativelanguage.googleapis.com/v1beta/openai",
    model: "gemini-2.0-flash",
  },
];

export function UserPage() {
  const { user, refreshUser } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab: UserTab =
    searchParams.get("tab") === "ai" ? "ai" : "history";

  // Profile name edit
  const [editingName, setEditingName] = useState(false);
  const [nameInput, setNameInput] = useState(user?.name || "");
  const [savingName, setSavingName] = useState(false);

  // History & XP state
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyError, setHistoryError] = useState("");

  // AI Provider settings state
  const [aiSettings, setAiSettings] = useState<UserAiSettings | null>(null);
  const [providerLabel, setProviderLabel] = useState("");
  const [apiBase, setApiBase] = useState("");
  const [model, setModel] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [aiLoading, setAiLoading] = useState(true);
  const [aiSaving, setAiSaving] = useState(false);
  const [aiTesting, setAiTesting] = useState(false);
  const [aiError, setAiError] = useState("");
  const [aiSuccess, setAiSuccess] = useState("");

  const setTab = (tab: UserTab) => {
    setSearchParams(tab === "history" ? {} : { tab });
  };

  useEffect(() => {
    setNameInput(user?.name || "");
  }, [user?.name]);

  const loadHistory = useCallback(async () => {
    setHistoryLoading(true);
    setHistoryError("");
    try {
      const items = await apiFetch<HistoryItem[]>("/api/users/me/history");
      setHistory(items);
    } catch (err) {
      setHistoryError(
        err instanceof ApiError ? err.message : "Failed to load history"
      );
    } finally {
      setHistoryLoading(false);
    }
  }, []);

  const loadAiSettings = useCallback(async () => {
    setAiLoading(true);
    try {
      const cfg = await apiFetch<UserAiSettings>("/api/users/me/ai-settings");
      setAiSettings(cfg);
      setProviderLabel(cfg.ai_provider_label);
      setApiBase(cfg.ai_api_base);
      setModel(cfg.ai_model);
    } catch (err) {
      setAiError(
        err instanceof ApiError ? err.message : "Failed to load AI settings"
      );
    } finally {
      setAiLoading(false);
    }
  }, []);

  useEffect(() => {
    loadHistory();
    loadAiSettings();
  }, [loadHistory, loadAiSettings]);

  async function handleSaveName(e: FormEvent) {
    e.preventDefault();
    if (!nameInput.trim()) return;
    setSavingName(true);
    try {
      await apiFetch("/api/users/me", {
        method: "PATCH",
        body: JSON.stringify({ name: nameInput.trim() }),
      });
      await refreshUser();
      setEditingName(false);
    } finally {
      setSavingName(false);
    }
  }

  async function handleSaveAi(e: FormEvent) {
    e.preventDefault();
    setAiSaving(true);
    setAiError("");
    setAiSuccess("");
    try {
      const payload: Record<string, string> = {
        ai_provider_label: providerLabel,
        ai_api_base: apiBase,
        ai_model: model,
      };
      if (apiKey.trim()) {
        payload.ai_api_key = apiKey.trim();
      }
      const updated = await apiFetch<UserAiSettings>("/api/users/me/ai-settings", {
        method: "PUT",
        body: JSON.stringify(payload),
      });
      setAiSettings(updated);
      setApiKey("");
      setAiSuccess(
        updated.active_source === "user"
          ? `Saved! Active provider: ${updated.ai_provider_label || "Custom"} (${updated.ai_model}).`
          : "Settings saved. Add an API key, base URL, and model to activate your custom provider."
      );
      refreshUser();
    } catch (err) {
      setAiError(err instanceof ApiError ? err.message : "Failed to save settings");
    } finally {
      setAiSaving(false);
    }
  }

  async function handleTestAi() {
    setAiTesting(true);
    setAiError("");
    setAiSuccess("");
    try {
      const res = await apiFetch<{
        ok: boolean;
        model: string;
        latency_ms: number;
      }>("/api/users/me/ai-settings/test", {
        method: "POST",
        body: JSON.stringify({
          ai_provider_label: providerLabel,
          ai_api_base: apiBase,
          ai_model: model,
          ai_api_key: apiKey.trim() || undefined,
        }),
      });
      setAiSuccess(
        `Connection verified for ${res.model} in ${res.latency_ms} ms.`
      );
    } catch (err) {
      setAiError(
        err instanceof ApiError ? err.message : "Connection test failed"
      );
    } finally {
      setAiTesting(false);
    }
  }

  async function handleResetAi() {
    if (!window.confirm("Remove your saved AI provider and revert to the server default?")) {
      return;
    }
    setAiSaving(true);
    setAiError("");
    setAiSuccess("");
    try {
      const updated = await apiFetch<UserAiSettings>("/api/users/me/ai-settings", {
        method: "DELETE",
      });
      setAiSettings(updated);
      setProviderLabel("");
      setApiBase("");
      setModel("");
      setApiKey("");
      setAiSuccess("Cleared custom provider. Using server default.");
      refreshUser();
    } catch (err) {
      setAiError(err instanceof ApiError ? err.message : "Failed to reset settings");
    } finally {
      setAiSaving(false);
    }
  }

  const initials = (user?.name || "P")
    .split(" ")
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  const roundKeys: RoundType[] = [
    "dsa",
    "machine_coding",
    "system_design",
    "behavioral",
  ];

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 space-y-6">
      {/* Dedicated Profile Header */}
      <div className="bg-[#121826] border border-[#243047] rounded-xl p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-5">
        <div className="flex items-center gap-4 min-w-0">
          <div className="w-16 h-16 rounded-2xl bg-sky-500/20 border border-sky-500/40 text-sky-300 text-xl font-bold flex items-center justify-center shrink-0">
            {initials}
          </div>
          <div className="min-w-0">
            {editingName ? (
              <form onSubmit={handleSaveName} className="flex items-center gap-2">
                <input
                  type="text"
                  required
                  value={nameInput}
                  onChange={(e) => setNameInput(e.target.value)}
                  className="bg-[#0B0F17] border border-[#243047] rounded-md px-2.5 py-1 text-sm text-[#F1F5F9] focus:outline-none focus:border-[#38BDF8]"
                />
                <button
                  type="submit"
                  disabled={savingName}
                  className="text-xs font-semibold px-2.5 py-1 rounded-md bg-[#38BDF8] text-[#0B0F17]"
                >
                  {savingName ? "..." : "Save"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEditingName(false);
                    setNameInput(user?.name || "");
                  }}
                  className="text-xs text-[#94A3B8] hover:text-[#F1F5F9]"
                >
                  Cancel
                </button>
              </form>
            ) : (
              <div className="flex items-center gap-2.5">
                <h1 className="text-xl font-semibold truncate">{user?.name}</h1>
                <button
                  onClick={() => setEditingName(true)}
                  className="text-[11px] text-[#38BDF8] hover:underline"
                >
                  Edit
                </button>
              </div>
            )}
            <div className="text-sm text-[#94A3B8] truncate">{user?.email}</div>
            <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] font-mono">
              <span className="px-2 py-0.5 rounded-full bg-[#1A2235] border border-[#243047] text-[#94A3B8]">
                Joined{" "}
                {user?.created_at
                  ? new Date(user.created_at).toLocaleDateString()
                  : "—"}
              </span>
              {aiSettings && (
                <span
                  className={`px-2 py-0.5 rounded-full border ${
                    aiSettings.active_source === "user"
                      ? "bg-emerald-500/15 text-[#22C55E] border-emerald-500/30"
                      : "bg-sky-500/15 text-[#38BDF8] border-sky-500/30"
                  }`}
                >
                  AI:{" "}
                  {aiSettings.active_source === "user"
                    ? `${aiSettings.ai_provider_label || "Custom"} · ${aiSettings.ai_model}`
                    : aiSettings.server_default_model
                    ? `Server Default · ${aiSettings.server_default_model}`
                    : "Not configured"}
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <div className="bg-[#0B0F17] border border-[#243047] rounded-xl px-4 py-2.5 text-center min-w-[96px]">
            <div className="text-[11px] text-[#94A3B8] flex items-center justify-center gap-1">
              <Sparkles className="w-3.5 h-3.5 text-[#38BDF8]" />
              Total XP
            </div>
            <div className="text-xl font-mono font-bold text-[#38BDF8]">
              {user?.xp_total ?? 0}
            </div>
          </div>
          <div className="bg-[#0B0F17] border border-[#243047] rounded-xl px-4 py-2.5 text-center min-w-[96px]">
            <div className="text-[11px] text-[#94A3B8] flex items-center justify-center gap-1">
              <Flame className="w-3.5 h-3.5 text-amber-300" />
              Streak
            </div>
            <div className="text-xl font-mono font-bold text-amber-300">
              {user?.streak_count ?? 0}d
            </div>
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-1 border-b border-[#243047]">
        <button
          onClick={() => setTab("history")}
          className={`inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium border-b-2 transition-colors ${
            activeTab === "history"
              ? "border-[#38BDF8] text-[#F1F5F9]"
              : "border-transparent text-[#94A3B8] hover:text-[#F1F5F9]"
          }`}
        >
          <History className="w-4 h-4" />
          History & XP
        </button>
        <button
          onClick={() => setTab("ai")}
          className={`inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium border-b-2 transition-colors ${
            activeTab === "ai"
              ? "border-[#38BDF8] text-[#F1F5F9]"
              : "border-transparent text-[#94A3B8] hover:text-[#F1F5F9]"
          }`}
        >
          <KeyRound className="w-4 h-4" />
          AI Provider Settings
        </button>
      </div>

      {/* Tab 1: History & XP */}
      {activeTab === "history" && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {roundKeys.map((rt) => {
              const avg = user?.round_averages?.[rt];
              return (
                <div
                  key={rt}
                  className="bg-[#121826] border border-[#243047] rounded-xl p-4"
                >
                  <div className="text-xs text-[#94A3B8]">
                    {ROUND_META[rt].label}
                  </div>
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

          {historyError && (
            <div className="bg-red-500/10 border border-red-500/30 text-[#EF4444] rounded-lg px-4 py-2 text-sm">
              {historyError}
            </div>
          )}

          <div className="bg-[#121826] border border-[#243047] rounded-xl overflow-hidden">
            <div className="px-5 py-3 border-b border-[#243047] text-sm font-medium">
              Your Attempt History (All Rooms)
            </div>
            {historyLoading ? (
              <div className="p-6 text-sm text-[#94A3B8]">Loading attempts...</div>
            ) : history.length === 0 ? (
              <div className="p-8 text-center text-sm text-[#94A3B8]">
                No attempts yet. Head to{" "}
                <Link to="/rooms" className="text-[#38BDF8] hover:underline">
                  your rooms
                </Link>{" "}
                to start solving.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-[#0B0F17] text-xs text-[#94A3B8] border-b border-[#243047]">
                    <tr>
                      <th className="px-5 py-3 font-medium">Question</th>
                      <th className="px-4 py-3 font-medium">Room</th>
                      <th className="px-4 py-3 font-medium">Round</th>
                      <th className="px-4 py-3 font-medium">Status</th>
                      <th className="px-4 py-3 font-medium">Duration</th>
                      <th className="px-4 py-3 font-medium">Score / XP</th>
                      <th className="px-4 py-3 font-medium text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#243047]">
                    {history.map((item) => (
                      <tr key={item.id} className="hover:bg-[#1A2235]/50">
                        <td className="px-5 py-3 font-medium text-[#F1F5F9]">
                          {item.question_title}
                        </td>
                        <td className="px-4 py-3 text-xs text-[#94A3B8]">
                          {item.room_name || "—"}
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
      )}

      {/* Tab 2: AI Provider Settings (BYOP) */}
      {activeTab === "ai" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleSaveAi}
            className="lg:col-span-8 bg-[#121826] border border-[#243047] rounded-xl p-6 space-y-5"
          >
            <div>
              <h2 className="text-base font-semibold">
                Bring Your Own AI Provider
              </h2>
              <p className="text-xs text-[#94A3B8] mt-1">
                Configure any OpenAI-compatible endpoint for your evaluations and
                Question Builder AI Assistant. If left unset, PeerPrep falls back
                to the server default.
              </p>
            </div>

            {aiLoading ? (
              <div className="text-sm text-[#94A3B8]">Loading AI settings...</div>
            ) : (
              <>
                {/* Quick Presets */}
                <div className="space-y-2">
                  <div className="text-xs font-medium text-[#94A3B8]">
                    Quick Presets
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {PROVIDER_PRESETS.map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => {
                          setProviderLabel(preset.label);
                          setApiBase(preset.base);
                          setModel(preset.model);
                          setAiSuccess("");
                          setAiError("");
                        }}
                        className="text-xs px-3 py-1.5 rounded-lg bg-[#0B0F17] hover:bg-[#1A2235] border border-[#243047] hover:border-[#38BDF8]/40 text-[#F1F5F9] transition-colors"
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-[#94A3B8] mb-1.5">
                      Provider Label
                    </label>
                    <input
                      type="text"
                      value={providerLabel}
                      onChange={(e) => setProviderLabel(e.target.value)}
                      placeholder="e.g. OpenRouter, Groq, OpenAI"
                      className="w-full bg-[#0B0F17] border border-[#243047] rounded-lg px-3.5 py-2 text-sm text-[#F1F5F9] focus:outline-none focus:border-[#38BDF8]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#94A3B8] mb-1.5">
                      Model ID
                    </label>
                    <input
                      type="text"
                      required
                      value={model}
                      onChange={(e) => setModel(e.target.value)}
                      placeholder="e.g. gpt-4o-mini"
                      className="w-full font-mono text-xs bg-[#0B0F17] border border-[#243047] rounded-lg px-3.5 py-2.5 text-[#F1F5F9] focus:outline-none focus:border-[#38BDF8]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#94A3B8] mb-1.5">
                    API Base URL (OpenAI-compatible)
                  </label>
                  <input
                    type="url"
                    required
                    value={apiBase}
                    onChange={(e) => setApiBase(e.target.value)}
                    placeholder="https://api.openai.com/v1"
                    className="w-full font-mono text-xs bg-[#0B0F17] border border-[#243047] rounded-lg px-3.5 py-2.5 text-[#F1F5F9] focus:outline-none focus:border-[#38BDF8]"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-xs font-medium text-[#94A3B8]">
                      API Key
                    </label>
                    {aiSettings?.ai_api_key_set && (
                      <span className="text-[11px] font-mono text-[#22C55E]">
                        Saved: {aiSettings.ai_api_key_masked}
                      </span>
                    )}
                  </div>
                  <div className="relative">
                    <input
                      type={showKey ? "text" : "password"}
                      value={apiKey}
                      onChange={(e) => setApiKey(e.target.value)}
                      placeholder={
                        aiSettings?.ai_api_key_set
                          ? "Leave blank to keep existing key, or paste a new key"
                          : "sk-..."
                      }
                      className="w-full font-mono text-xs bg-[#0B0F17] border border-[#243047] rounded-lg pl-3.5 pr-10 py-2.5 text-[#F1F5F9] focus:outline-none focus:border-[#38BDF8]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowKey((v) => !v)}
                      title={showKey ? "Hide key" : "Show key"}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#94A3B8] hover:text-[#F1F5F9]"
                    >
                      {showKey ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </div>

                {aiError && (
                  <div className="text-xs text-[#EF4444] bg-red-500/10 border border-red-500/30 rounded-lg px-3 py-2">
                    {aiError}
                  </div>
                )}
                {aiSuccess && (
                  <div className="text-xs text-[#22C55E] bg-emerald-500/10 border border-emerald-500/30 rounded-lg px-3 py-2 inline-flex items-center gap-1.5 w-full">
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    <span>{aiSuccess}</span>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                  <button
                    type="button"
                    onClick={handleResetAi}
                    disabled={aiSaving || aiSettings?.active_source !== "user"}
                    className="inline-flex items-center gap-1.5 text-xs text-[#94A3B8] hover:text-[#EF4444] disabled:opacity-40"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Reset to Server Default
                  </button>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={aiTesting || !apiBase.trim() || !model.trim()}
                      onClick={handleTestAi}
                      className="inline-flex items-center gap-1.5 text-xs font-medium px-3.5 py-2 rounded-lg bg-[#1A2235] hover:bg-[#243047] border border-[#243047] text-[#F1F5F9] disabled:opacity-50"
                    >
                      {aiTesting ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Zap className="w-3.5 h-3.5 text-amber-300" />
                      )}
                      {aiTesting ? "Testing..." : "Test Connection"}
                    </button>
                    <button
                      type="submit"
                      disabled={aiSaving}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold px-4 py-2 rounded-lg bg-[#38BDF8] hover:bg-sky-400 text-[#0B0F17] disabled:opacity-50"
                    >
                      <Save className="w-3.5 h-3.5" />
                      {aiSaving ? "Saving..." : "Save Provider"}
                    </button>
                  </div>
                </div>
              </>
            )}
          </form>

          {/* Info Card */}
          <aside className="lg:col-span-4 bg-[#121826] border border-[#243047] rounded-xl p-5 space-y-3 h-fit">
            <h3 className="text-sm font-semibold">How It Works</h3>
            <ul className="text-xs text-[#94A3B8] space-y-2 list-disc pl-4 leading-relaxed">
              <li>
                Your saved provider is used for{" "}
                <strong className="text-[#F1F5F9]">AI Question Assistant</strong>{" "}
                and your own{" "}
                <strong className="text-[#F1F5F9]">attempt evaluations</strong>.
              </li>
              <li>
                Your API key is stored server-side and{" "}
                <strong className="text-[#F1F5F9]">never returned</strong> in
                plain text to the browser.
              </li>
              <li>
                Trailing <code className="font-mono text-[#38BDF8]">/chat/completions</code>{" "}
                is handled automatically.
              </li>
              <li>
                Transient 429/5xx errors retry up to 3 times with backoff.
              </li>
            </ul>
          </aside>
        </div>
      )}
    </div>
  );
}
