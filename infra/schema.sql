CREATE EXTENSION IF NOT EXISTS "pgcrypto";

CREATE TABLE IF NOT EXISTS users (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name              TEXT NOT NULL,
    email             TEXT UNIQUE NOT NULL,
    password_hash     TEXT NOT NULL,
    xp_total          INT NOT NULL DEFAULT 0,
    streak_count      INT NOT NULL DEFAULT 0,
    last_active_date  DATE,
    ai_provider_label TEXT NOT NULL DEFAULT '',
    ai_api_base       TEXT NOT NULL DEFAULT '',
    ai_model          TEXT NOT NULL DEFAULT '',
    ai_api_key        TEXT NOT NULL DEFAULT '',
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS rooms (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name              TEXT NOT NULL,
    invite_code       TEXT UNIQUE NOT NULL,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS room_members (
    room_id           UUID NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
    user_id           UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    joined_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (room_id, user_id)
);

CREATE TABLE IF NOT EXISTS questions (
    id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    room_id              UUID NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
    created_by           UUID NOT NULL REFERENCES users(id),
    round_type           TEXT NOT NULL CHECK (round_type IN ('dsa', 'machine_coding', 'system_design', 'behavioral')),
    title                TEXT NOT NULL,
    prompt_md            TEXT NOT NULL,
    starter_code         TEXT NOT NULL DEFAULT '',
    language             TEXT NOT NULL DEFAULT 'python',
    test_cases_json      JSONB NOT NULL DEFAULT '[]'::jsonb,
    rubric_notes         TEXT NOT NULL DEFAULT '',
    time_limit_sec       INT NOT NULL DEFAULT 2700,
    is_archived          BOOLEAN NOT NULL DEFAULT FALSE,
    author_bonus_awarded BOOLEAN NOT NULL DEFAULT FALSE,
    created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS attempts (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    question_id       UUID NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
    solved_by         UUID NOT NULL REFERENCES users(id),
    status            TEXT NOT NULL DEFAULT 'in_progress'
                      CHECK (status IN ('in_progress', 'submitted', 'evaluating', 'evaluated', 'evaluation_failed')),
    started_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    submitted_at      TIMESTAMPTZ,
    duration_sec      INT,
    late_submission   BOOLEAN NOT NULL DEFAULT FALSE,
    code_snapshot     TEXT NOT NULL DEFAULT '',
    language          TEXT NOT NULL DEFAULT 'python',
    notes_md          TEXT NOT NULL DEFAULT '',
    diagram_png_b64   TEXT,
    ui_screenshot_b64 TEXT,
    test_results_json JSONB,
    eval_retry_count  INT NOT NULL DEFAULT 0,
    eval_last_error   TEXT
);

CREATE TABLE IF NOT EXISTS evaluations (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    attempt_id          UUID UNIQUE NOT NULL REFERENCES attempts(id) ON DELETE CASCADE,
    model_name          TEXT NOT NULL,
    rubric_scores_json  JSONB NOT NULL,
    overall_score       INT NOT NULL CHECK (overall_score BETWEEN 0 AND 100),
    xp_awarded          INT NOT NULL DEFAULT 0,
    feedback_md         TEXT NOT NULL,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS interview_calls (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    room_id           UUID NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
    question_id       UUID REFERENCES questions(id) ON DELETE SET NULL,
    created_by        UUID NOT NULL REFERENCES users(id),
    title             TEXT NOT NULL,
    scheduled_for     TIMESTAMPTZ NOT NULL,
    duration_min      INT NOT NULL DEFAULT 45,
    livekit_room_name TEXT UNIQUE NOT NULL,
    status            TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'live', 'completed', 'cancelled')),
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_questions_room ON questions(room_id);
CREATE INDEX IF NOT EXISTS idx_attempts_question ON attempts(question_id);
CREATE INDEX IF NOT EXISTS idx_attempts_user_status ON attempts(solved_by, status);
CREATE UNIQUE INDEX IF NOT EXISTS idx_attempts_active_unique
    ON attempts(question_id, solved_by)
    WHERE status = 'in_progress';
CREATE INDEX IF NOT EXISTS idx_calls_room ON interview_calls(room_id, scheduled_for);
