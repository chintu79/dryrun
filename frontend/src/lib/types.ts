export type RoundType = "dsa" | "machine_coding" | "system_design" | "behavioral";
export type SupportedLanguage = "python" | "javascript" | "typescript" | "cpp" | "java";
export type AttemptStatus =
  | "in_progress"
  | "submitted"
  | "evaluating"
  | "evaluated"
  | "evaluation_failed";

export interface RoundAverage {
  avg_score: number;
  count: number;
}

export interface UserProfile {
  id: string;
  name: string;
  email: string;
  xp_total: number;
  streak_count: number;
  last_active_date: string | null;
  ai_provider_label?: string;
  ai_api_base?: string;
  ai_model?: string;
  ai_api_key_set?: boolean;
  ai_api_key_masked?: string;
  created_at: string;
  round_averages: Partial<Record<RoundType, RoundAverage>>;
}

export interface UserAiSettings {
  ai_provider_label: string;
  ai_api_base: string;
  ai_model: string;
  ai_api_key_set: boolean;
  ai_api_key_masked: string;
  active_source: "user" | "server";
  server_default_model: string;
}

export interface RoomSummary {
  id: string;
  name: string;
  invite_code: string;
  created_at: string;
  member_count: number;
  question_count: number;
}

export interface RoomMember {
  id: string;
  name: string;
  email: string;
  xp_total: number;
  streak_count: number;
  joined_at: string;
}

export interface RoomDetail {
  id: string;
  name: string;
  invite_code: string;
  created_at: string;
  members: RoomMember[];
}

export interface TestCaseItem {
  input: string;
  expected_output: string;
  is_hidden: boolean;
}

export interface Question {
  id: string;
  room_id: string;
  created_by: string;
  author_name?: string;
  round_type: RoundType;
  title: string;
  prompt_md: string;
  starter_code: string;
  language: SupportedLanguage;
  test_cases_json: TestCaseItem[];
  test_case_count?: number;
  rubric_notes: string;
  time_limit_sec: number;
  is_archived: boolean;
  author_bonus_awarded: boolean;
  created_at: string;
  updated_at: string;
  my_latest_attempt_id?: string | null;
  my_latest_attempt_status?: AttemptStatus | null;
  my_latest_attempt_started_at?: string | null;
  my_latest_score?: number | null;
  my_latest_xp?: number | null;
  partner_latest_attempt_id?: string | null;
  partner_latest_attempt_status?: AttemptStatus | null;
  partner_name?: string | null;
  partner_latest_score?: number | null;
  partner_latest_xp?: number | null;
}

export interface AttemptDetail {
  id: string;
  question_id: string;
  room_id: string;
  solved_by: string;
  solver_name: string;
  status: AttemptStatus;
  started_at: string;
  updated_at: string;
  submitted_at: string | null;
  duration_sec: number | null;
  late_submission: boolean;
  code_snapshot: string;
  language: SupportedLanguage;
  notes_md: string;
  round_type: RoundType;
  title: string;
  prompt_md: string;
  starter_code: string;
  rubric_notes: string;
  time_limit_sec: number;
  grace_sec: number;
  server_now: string;
  remaining_sec: number;
  public_test_cases: TestCaseItem[];
  hidden_test_count: number;
  evaluation: Evaluation | null;
}

export interface Evaluation {
  id: string;
  attempt_id: string;
  model_name: string;
  rubric_scores_json: Record<string, number>;
  overall_score: number;
  xp_awarded: number;
  feedback_md: string;
  created_at: string;
}

export interface HistoryItem {
  id: string;
  question_id: string;
  room_id?: string;
  room_name?: string;
  solved_by: string;
  solver_name: string;
  status: AttemptStatus;
  started_at: string;
  submitted_at: string | null;
  duration_sec: number | null;
  late_submission: boolean;
  question_title: string;
  round_type: RoundType;
  time_limit_sec: number;
  overall_score: number | null;
  xp_awarded: number | null;
  model_name: string | null;
}

export interface TestCaseResult {
  index: number;
  is_hidden: boolean;
  passed: boolean;
  status: string;
  input: string | null;
  expected_output: string | null;
  stdout: string | null;
  stderr: string;
  time_ms: number;
}

export interface TestRunResult {
  mode: "judge0" | "mock" | "empty";
  total: number;
  passed_count: number;
  pass_pct: number;
  cases: TestCaseResult[];
  note?: string;
}

export interface EvaluationResponse {
  attempt_status: AttemptStatus;
  attempt: {
    id: string;
    status: AttemptStatus;
    duration_sec: number | null;
    late_submission: boolean;
    eval_retry_count: number;
    eval_last_error: string | null;
    test_results_json: TestRunResult | null;
    diagram_png_b64: string | null;
    ui_screenshot_b64: string | null;
    code_snapshot: string;
    notes_md: string;
    room_id: string;
    question_id: string;
    question_title: string;
    round_type: RoundType;
  };
  evaluation: Evaluation | null;
}

export interface InterviewCall {
  id: string;
  room_id: string;
  room_name?: string;
  question_id: string | null;
  question_title?: string | null;
  question_round_type?: RoundType | null;
  created_by: string;
  creator_name?: string;
  title: string;
  scheduled_for: string;
  duration_min: number;
  livekit_room_name: string;
  status: "scheduled" | "live" | "completed" | "cancelled";
  created_at: string;
}

export interface LinkedQuestion {
  id: string;
  title: string;
  round_type: RoundType;
  prompt_md: string;
  time_limit_sec: number;
}
