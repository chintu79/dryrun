import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  GridLayout,
  LiveKitRoom,
  ParticipantTile,
  RoomAudioRenderer,
  useLocalParticipant,
  useTracks,
} from "@livekit/components-react";
import "@livekit/components-styles";
import { Track } from "livekit-client";
import {
  FileText,
  Mic,
  MicOff,
  MonitorUp,
  PhoneOff,
  Video,
  VideoOff,
  X,
} from "lucide-react";
import { MarkdownView } from "../components/MarkdownView";
import { apiFetch, ApiError } from "../lib/api";
import { ROUND_META } from "../lib/format";
import type { LinkedQuestion } from "../lib/types";

interface TokenPayload {
  token: string;
  server_url: string;
  room_name: string;
  title: string;
  duration_min: number;
  linked_question: LinkedQuestion | null;
}

function CallStage({
  title,
  linkedQuestion,
  onLeave,
}: {
  title: string;
  linkedQuestion: LinkedQuestion | null;
  onLeave: () => void;
}) {
  const {
    localParticipant,
    isMicrophoneEnabled,
    isCameraEnabled,
    isScreenShareEnabled,
  } = useLocalParticipant();
  const [drawerOpen, setDrawerOpen] = useState(false);

  const tracks = useTracks(
    [
      { source: Track.Source.Camera, withPlaceholder: true },
      { source: Track.Source.ScreenShare, withPlaceholder: false },
    ],
    { onlySubscribed: false }
  );

  return (
    <div className="h-screen w-screen bg-[#0B0F17] text-[#F1F5F9] flex flex-col overflow-hidden">
      {/* Minimal top strip */}
      <header className="h-12 shrink-0 px-4 border-b border-[#243047] bg-[#121826]/90 flex items-center justify-between">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="w-2 h-2 rounded-full bg-[#22C55E]" />
          <span className="text-sm font-semibold truncate">{title}</span>
        </div>
        <span className="text-xs font-mono text-[#94A3B8]">
          LiveKit 2-Person Tunnel
        </span>
      </header>

      <div className="flex-1 flex min-h-0 relative">
        <div className="flex-1 p-3 min-w-0" data-lk-theme="default">
          <GridLayout tracks={tracks} style={{ height: "100%" }}>
            <ParticipantTile />
          </GridLayout>
          <RoomAudioRenderer />
        </div>

        {/* Collapsible Linked Question Drawer */}
        {drawerOpen && linkedQuestion && (
          <aside className="w-full sm:w-96 border-l border-[#243047] bg-[#121826] flex flex-col min-h-0">
            <div className="px-4 py-3 border-b border-[#243047] flex items-center justify-between gap-2">
              <div className="min-w-0">
                <span
                  className={`text-[10px] font-medium px-2 py-0.5 rounded-full border ${
                    ROUND_META[linkedQuestion.round_type].badgeClass
                  }`}
                >
                  {ROUND_META[linkedQuestion.round_type].label}
                </span>
                <div className="text-sm font-semibold truncate mt-1">
                  {linkedQuestion.title}
                </div>
              </div>
              <button
                onClick={() => setDrawerOpen(false)}
                className="p-1 rounded text-[#94A3B8] hover:text-[#F1F5F9]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-4">
              <MarkdownView content={linkedQuestion.prompt_md} />
            </div>
          </aside>
        )}

        {/* Floating Bottom Dock */}
        <div className="absolute bottom-5 left-1/2 -translate-x-1/2 bg-[#121826]/95 border border-[#243047] rounded-full px-3 py-2 flex items-center gap-2 shadow-2xl">
          <button
            onClick={() =>
              localParticipant.setMicrophoneEnabled(!isMicrophoneEnabled)
            }
            title="Toggle microphone"
            className={`p-2.5 rounded-full transition-colors ${
              isMicrophoneEnabled
                ? "bg-[#1A2235] text-[#F1F5F9] hover:bg-[#243047]"
                : "bg-red-500/20 text-[#EF4444] border border-red-500/40"
            }`}
          >
            {isMicrophoneEnabled ? (
              <Mic className="w-4 h-4" />
            ) : (
              <MicOff className="w-4 h-4" />
            )}
          </button>

          <button
            onClick={() => localParticipant.setCameraEnabled(!isCameraEnabled)}
            title="Toggle camera"
            className={`p-2.5 rounded-full transition-colors ${
              isCameraEnabled
                ? "bg-[#1A2235] text-[#F1F5F9] hover:bg-[#243047]"
                : "bg-red-500/20 text-[#EF4444] border border-red-500/40"
            }`}
          >
            {isCameraEnabled ? (
              <Video className="w-4 h-4" />
            ) : (
              <VideoOff className="w-4 h-4" />
            )}
          </button>

          <button
            onClick={() =>
              localParticipant.setScreenShareEnabled(!isScreenShareEnabled)
            }
            title="Share screen"
            className={`p-2.5 rounded-full transition-colors ${
              isScreenShareEnabled
                ? "bg-[#38BDF8]/20 text-[#38BDF8] border border-[#38BDF8]/40"
                : "bg-[#1A2235] text-[#F1F5F9] hover:bg-[#243047]"
            }`}
          >
            <MonitorUp className="w-4 h-4" />
          </button>

          {linkedQuestion && (
            <button
              onClick={() => setDrawerOpen((v) => !v)}
              title="Toggle linked question"
              className={`px-3 py-2 rounded-full text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
                drawerOpen
                  ? "bg-[#38BDF8]/20 text-[#38BDF8] border border-[#38BDF8]/40"
                  : "bg-[#1A2235] text-[#F1F5F9] hover:bg-[#243047]"
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              Question
            </button>
          )}

          <button
            onClick={onLeave}
            title="Leave call"
            className="ml-1 px-4 py-2 rounded-full bg-[#EF4444] hover:bg-red-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
          >
            <PhoneOff className="w-3.5 h-3.5" />
            Leave
          </button>
        </div>
      </div>
    </div>
  );
}

export function CallTunnelPage() {
  const { sessionId } = useParams<{ sessionId: string }>();
  const navigate = useNavigate();
  const [payload, setPayload] = useState<TokenPayload | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!sessionId) return;
    apiFetch<TokenPayload>(`/api/interviews/${sessionId}/token`, {
      method: "POST",
    })
      .then(setPayload)
      .catch((err) => {
        setError(
          err instanceof ApiError
            ? err.message
            : "Failed to connect to LiveKit video tunnel"
        );
      });
  }, [sessionId]);

  if (error) {
    return (
      <div className="h-screen bg-[#0B0F17] text-[#F1F5F9] flex flex-col items-center justify-center gap-4 p-6">
        <div className="text-sm text-[#EF4444] bg-red-500/10 border border-red-500/30 rounded-xl px-4 py-3">
          {error}
        </div>
        <button
          onClick={() => navigate("/interviews")}
          className="text-sm text-[#38BDF8] hover:underline"
        >
          ← Back to Interviews
        </button>
      </div>
    );
  }

  if (!payload) {
    return (
      <div className="h-screen bg-[#0B0F17] text-[#94A3B8] flex items-center justify-center text-sm">
        Connecting to face-to-face tunnel...
      </div>
    );
  }

  const serverUrl =
    payload.server_url ||
    import.meta.env.VITE_LIVEKIT_URL ||
    "ws://localhost:7880";

  return (
    <LiveKitRoom
      token={payload.token}
      serverUrl={serverUrl}
      audio={true}
      video={true}
      onDisconnected={() => navigate("/interviews")}
      style={{ height: "100vh" }}
    >
      <CallStage
        title={payload.title}
        linkedQuestion={payload.linked_question}
        onLeave={() => navigate("/interviews")}
      />
    </LiveKitRoom>
  );
}
