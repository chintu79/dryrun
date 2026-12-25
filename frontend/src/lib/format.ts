import type { AttemptStatus, RoundType, SupportedLanguage } from "./types";

export const ROUND_META: Record<
  RoundType,
  { label: string; badgeClass: string }
> = {
  dsa: {
    label: "DSA",
    badgeClass: "bg-sky-500/15 text-sky-300 border-sky-500/30",
  },
  machine_coding: {
    label: "Machine Coding",
    badgeClass: "bg-violet-500/15 text-violet-300 border-violet-500/30",
  },
  system_design: {
    label: "System Design",
    badgeClass: "bg-amber-500/15 text-amber-300 border-amber-500/30",
  },
  behavioral: {
    label: "Behavioral",
    badgeClass: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
  },
};

export const LANGUAGE_LABELS: Record<SupportedLanguage, string> = {
  python: "Python 3",
  javascript: "JavaScript",
  typescript: "TypeScript",
  cpp: "C++",
  java: "Java",
};

export const STATUS_META: Record<
  AttemptStatus,
  { label: string; className: string }
> = {
  in_progress: {
    label: "In Progress",
    className: "bg-sky-500/15 text-sky-300 border-sky-500/30",
  },
  submitted: {
    label: "Submitted",
    className: "bg-slate-500/15 text-slate-300 border-slate-500/30",
  },
  evaluating: {
    label: "Evaluating...",
    className: "bg-amber-500/15 text-amber-300 border-amber-500/30",
  },
  evaluated: {
    label: "Evaluated",
    className: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
  },
  evaluation_failed: {
    label: "Eval Failed",
    className: "bg-red-500/15 text-red-300 border-red-500/30",
  },
};

export function formatTimer(totalSec: number): string {
  const clamped = Math.max(0, Math.floor(totalSec));
  const hrs = Math.floor(clamped / 3600);
  const mins = Math.floor((clamped % 3600) / 60);
  const secs = clamped % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return hrs > 0
    ? `${pad(hrs)}:${pad(mins)}:${pad(secs)}`
    : `${pad(mins)}:${pad(secs)}`;
}

export function formatMinutes(seconds: number): string {
  const mins = Math.round(seconds / 60);
  return `${mins}m`;
}
