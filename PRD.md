# PeerPrep — Complete PRD, UI/UX Spec & Starter Files

A dual-role, 2-person mock interview platform that decouples **asynchronous question solving** from **scheduled face-to-face video interviews**, powered by open-source **LiveKit**, **Judge0**, and **`inkling-2-mini`** as the AI evaluator.

---

# Part 1: Product Requirements Document (PRD)

## 1. Overview & Vision
PeerPrep removes the friction of peer practice by eliminating rigid interviewer/candidate account types. Both room members hold equal permissions: either person can add questions anytime, solve any question with a server-authoritative timer, schedule a face-to-face interview call when needed, and receive objective grading and XP from an AI evaluator (`inkling-2-mini`).

## 2. Goals & Non-Goals
* **Goals:**
  * Equal-permission 2-person rooms with invite codes.
  * Support for **DSA**, **Machine Coding**, **System Design**, and **Behavioral / Core CS**.
  * Reliable **server-authoritative timers** that survive refreshes and tab switches.
  * Independent **open-source video tunnel** (LiveKit) triggered via scheduling.
  * Automated, fair rewards via **Judge0** (deterministic tests) + **`inkling-2-mini`** (structured multimodal rubric evaluation).
* **Non-Goals (v1):**
  * Public social feed, global leaderboards, or matchmaking with strangers.
  * Multi-user calls larger than 2 participants.
  * Real-time collaborative CRDT editing during live calls (deferred to v2; calls are face-to-face + screen share + optional linked question review).

## 3. Functional Requirements

| ID | Feature | Requirement | Priority |
| :--- | :--- | :--- | :--- |
| **FR-1** | Auth & Profile | Email/password signup & login with JWT auth; profile displays `xp_total`, `streak_count`, and per-round average score. | P0 |
| **FR-2** | 2-Person Rooms | Create a room (generates 8-char invite code) and join via code. Hard cap of **2 members** per room (`room_members`). Both have equal read/write access. | P0 |
| **FR-3** | Question Hub | Either member can create, edit, or archive questions anytime with: `round_type`, `title`, `prompt_md`, `time_limit_sec`, optional `starter_code`, `test_cases_json`, and `rubric_notes`. | P0 |
| **FR-4** | Async Attempt & Timer | Either member can start an attempt on any question. Backend records `started_at` (UTC). Client computes remaining time from server clock. Auto-locks submission when `time_limit_sec + grace_sec` expires. | P0 |
| **FR-5** | DSA Execution | Run/submit code against public/hidden test cases via **Judge0** sandbox with CPU and memory limits. | P1 |
| **FR-6** | AI Evaluator (`inkling-2-mini`) | On submission lock, async worker evaluates artifacts using short, focused JSON rubric prompts with explicit `max_tokens` caps. Stores rubric scores, feedback Markdown, and XP. | P1 |
| **FR-7** | Rewards Engine | Compute XP from test pass rate (DSA), AI rubric score, time bonus, and question-author bonus (awarded once a partner completes the authored question). | P1 |
| **FR-8** | Interview Scheduler | Separate `/interviews` view to schedule, reschedule, or cancel face-to-face slots (`scheduled_for`, `duration_min`, optional linked `question_id`). | P1 |
| **FR-9** | LiveKit Video Tunnel | Separate `/call/:sessionId` route. Backend mints short-lived LiveKit access tokens restricted to the 2 room members. Supports mic/cam toggle and screen share. | P1 |
| **FR-10** | Rich Round Workspaces | **Machine Coding:** Sandpack live preview + screenshot capture on submit. **System Design:** Excalidraw canvas + PNG export on submit for multimodal `inkling-2-mini` grading. | P2 |

## 4. Non-Functional Requirements
* **Timer Accuracy:** Server-authoritative timestamps; ~±2s drift tolerance; 15-second grace window on network-delayed submissions.
* **Security & Isolation:** Never execute untrusted user code on the API server; isolate execution inside Judge0 containers. LiveKit tokens expire after 2 hours and are bound to a single `livekit_room_name`.
* **AI Cost & Reliability Guardrails:** Set `max_tokens` and lower/medium reasoning effort for routine grading to avoid repetitive reasoning loops. Retry failed AI calls up to 3 times with exponential backoff; mark attempt as `evaluation_failed` with manual retry button if exhausted.
* **Data Retention:** Store final code snapshots, PNG exports, test results, and evaluation reports so past attempts remain reviewable.

## 5. Evaluation & Reward Formula
* **DSA (`0–100 XP`):**
  `XP = (test_pass_pct * 50) + (ai_code_quality * 30) + (time_bonus * 20)`
  * `time_bonus`: `1.0` if solved within 80% of limit and `test_pass_pct == 1.0`, `0.5` if within 100%, `0.0` otherwise.
* **Machine Coding / System Design / Behavioral (`0–100 XP`):** Weighted average of `inkling-2-mini` rubric criteria (correctness/requirements, modularity/architecture, clarity/edge cases).
* **Author Bonus (`+15 XP`):** Awarded to `question.created_by` the first time the other member submits a completed attempt on that question.

## 6. Success Metrics
* **Completion Rate:** Share of started attempts that reach `submitted` and `evaluated`.
* **Evaluation Latency:** Median time from submission lock to completed `inkling-2-mini` report (target: under ~25s for text/DSA, under ~45s for multimodal).
* **Weekly Active Pairs:** Percentage of 2-person rooms completing at least 1 async attempt and 1 scheduled call per week.

---

# Part 2: UI/UX Specification

## 1. Design Direction & Tokens
Dark-mode-first, developer-focused aesthetic with minimal visual noise.

| Token | Value | Usage |
| :--- | :--- | :--- |
| `--bg-canvas` | `#0B0F17` | Main application background |
| `--bg-surface` | `#121826` | Cards, panels, modals |
| `--bg-elevated` | `#1A2235` | Hover states, active tabs, dropdowns |
| `--border-subtle` | `#243047` | Hairline dividers and panel splits |
| `--text-primary` | `#F1F5F9` | Headings, primary content |
| `--text-secondary` | `#94A3B8` | Metadata, timestamps, hints |
| `--accent-primary` | `#38BDF8` | Primary CTAs, active timer ring |
| `--accent-success` | `#22C55E` | Passed tests, XP gains, live call status |
| `--accent-warn` | `#F59E0B` | Timer under 20% remaining |
| `--accent-danger` | `#EF4444` | Timer under 60s, failed tests, hang up |

* **Typography:** `Inter` (UI chrome & prose) + `JetBrains Mono` (code editor, timer digits, test output, invite codes).

## 2. Sitemap & Navigation
Top persistent bar (`56px` height):
* Left: Brand mark (`PeerPrep`) + Room switcher.
* Center: 3 tabs — **Question Hub** (`/rooms/:roomId`) | **Interviews** (`/interviews`) | **History & XP** (`/rooms/:roomId/history`).
* Right: Streak pill, XP badge, user avatar.

## 3. Screen-by-Screen Layouts

### A. Question Hub (`/rooms/:roomId`)
* **Top Strip:** Room name, invite code chip with one-click copy, partner status dot, and **`+ Add Question`** button.
* **Filter Bar:** Round type pills (`All`, `DSA`, `Machine Coding`, `System Design`, `Behavioral`), status filter (`Open`, `Attempted`, `Evaluated`).
* **Card Grid:** Round badge + time limit, title + 2-line prompt preview, author label (`Added by You` / `Added by Partner`), action button (`Start Attempt` or `View Report`).

### B. Question Builder (`/rooms/:roomId/questions/new`)
* Left: Form fields — Title, Round Type, Time Limit (`15m`, `30m`, `45m`, `60m`, `90m`, custom), Prompt (Markdown), Starter Code (language selector), Optional Test Cases (DSA), Rubric Hints (optional guidance for `inkling-2-mini`).
* Right: Live Markdown preview.

### C. Attempt Workspace (`/attempts/:attemptId`)
Full-viewport (`100vh`) workspace with a locked `48px` header:
* **Header:** Back warning, Question Title, **Server-Synced Monospace Timer**, save status pill, **`Submit & Evaluate`** button.
* **Body Layouts by Round:**
  * **DSA:** Left (`38%`) prompt & constraints; Right (`62%`) vertical split with Monaco Editor (`70%`) and Test Console (`30%`).
  * **Machine Coding:** Collapsible prompt rail (`22%`), Sandpack file tree + editor (`43%`), live preview iframe (`35%`).
  * **System Design:** Full-bleed Excalidraw canvas (`75%`) + collapsible Architecture Notes Markdown panel (`25%`).
  * **Behavioral:** Centered reading column (`720px`) with prompt card and structured STAR response editor.
* **Timer UX States:** Normal (`>20%` left, cyan), Warning (`<=20%`, amber pulse), Critical (`<=60s`, red banner), Expired (`00:00`, read-only + auto-submit).

### D. Evaluation Report (`/attempts/:attemptId/report`)
* **Hero Row:** Radial score (`0–100`), XP earned chip, model tag (`Evaluated by inkling-2-mini`).
* **Rubric Bars:** 3–4 horizontal score bars (e.g., Correctness, Code Quality, Complexity, Edge Cases).
* **Feedback:** Markdown with *Strengths*, *Areas to Improve*, and *Suggested Next Step*.
* **Artifact Review:** Read-only code snapshot, test pass table, or exported diagram/UI screenshot.
* **Action Footer:** **`Schedule Live Review Call`** button (pre-fills `/interviews` with `question_id`).

### E. Interview Scheduler (`/interviews`)
* Split view: Left (`60%`) upcoming & past scheduled interviews list; Right (`40%`) quick **`Schedule Call`** card (Title, Date/Time, Duration, Optional Linked Question).
* Upcoming slots display a countdown and a **`Join Video Tunnel`** button activating 10 minutes before `scheduled_for`.

### F. Separate Video Tunnel (`/call/:sessionId`)
* Full-screen dark canvas (`100vh`) with **LiveKit** 2-tile responsive video layout.
* Floating bottom dock: **Mic**, **Camera**, **Screen Share**, **Toggle Linked Question Drawer**, and red **`Leave Call`** button.

---

# Part 3: Repository Structure

```text
peerprep/
├── README.md
├── infra/
│   ├── .env.example
│   ├── docker-compose.yml
│   └── schema.sql
├── backend/
│   ├── .env.example
│   ├── requirements.txt
│   └── app/
│       ├── evaluator.py
│       └── main.py
└── frontend/
    ├── .env.example
    ├── package.json
    └── src/
        ├── App.tsx
        └── pages/
            └── CallTunnel.tsx
```

---

# Part 4: Starter Files

## `infra/.env.example`
```env
POSTGRES_USER=postgres
POSTGRES_PASSWORD=postgres
POSTGRES_DB=peerprep
LIVEKIT_API_KEY=devkey
LIVEKIT_API_SECRET=secretsecretsecretsecretsecret12
```

## `infra/docker-compose.yml`
```yaml
services:
  postgres:
    image: postgres:16-alpine
    restart: unless-stopped
    environment:
      POSTGRES_USER: ${POSTGRES_USER:-postgres}
      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD:-postgres}
      POSTGRES_DB: ${POSTGRES_DB:-peerprep}
    ports:
      - "5432:5432"
    volumes:
      - pgdata:/var/lib/postgresql/data
      - ./schema.sql:/docker-entrypoint-initdb.d/01-schema.sql:ro

  redis:
    image: redis:7-alpine
    restart: unless-stopped
    ports:
      - "6379:6379"

  livekit:
    image: livekit/livekit-server:latest
    restart: unless-stopped
    command: --dev --bind 0.0.0.0
    environment:
      LIVEKIT_KEYS: "${LIVEKIT_API_KEY:-devkey}: ${LIVEKIT_API_SECRET:-secretsecretsecretsecretsecret12}"
    ports:
      - "7880:7880"
      - "7881:7881"
      - "50000-50020:50000-50020/udp"

volumes:
  pgdata:
```

## `infra/schema.sql`
```sql
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

CREATE TABLE users (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name            TEXT NOT NULL,
    email           TEXT UNIQUE NOT NULL,
    password_hash   TEXT NOT NULL,
    xp_total        INT NOT NULL DEFAULT 0,
    streak_count    INT NOT NULL DEFAULT 0,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE rooms (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name            TEXT NOT NULL,
    invite_code     TEXT UNIQUE NOT NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE room_members (
    room_id         UUID NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
    user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    joined_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (room_id, user_id)
);

CREATE TABLE questions (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    room_id         UUID NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
    created_by      UUID NOT NULL REFERENCES users(id),
    round_type      TEXT NOT NULL CHECK (round_type IN ('dsa', 'machine_coding', 'system_design', 'behavioral')),
    title           TEXT NOT NULL,
    prompt_md       TEXT NOT NULL,
    starter_code    TEXT DEFAULT '',
    language        TEXT DEFAULT 'python',
    test_cases_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    rubric_notes    TEXT DEFAULT '',
    time_limit_sec  INT NOT NULL DEFAULT 2700,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE attempts (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    question_id       UUID NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
    solved_by         UUID NOT NULL REFERENCES users(id),
    status            TEXT NOT NULL DEFAULT 'in_progress'
                      CHECK (status IN ('in_progress', 'submitted', 'evaluating', 'evaluated', 'evaluation_failed')),
    started_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    submitted_at      TIMESTAMPTZ,
    duration_sec      INT,
    code_snapshot     TEXT DEFAULT '',
    notes_md          TEXT DEFAULT '',
    diagram_png_b64   TEXT,
    ui_screenshot_b64 TEXT,
    test_results_json JSONB
);

CREATE TABLE evaluations (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    attempt_id          UUID UNIQUE NOT NULL REFERENCES attempts(id) ON DELETE CASCADE,
    model_name          TEXT NOT NULL,
    rubric_scores_json  JSONB NOT NULL,
    overall_score       INT NOT NULL CHECK (overall_score BETWEEN 0 AND 100),
    xp_awarded          INT NOT NULL DEFAULT 0,
    feedback_md         TEXT NOT NULL,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE interview_calls (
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

CREATE INDEX idx_questions_room ON questions(room_id);
CREATE INDEX idx_attempts_question ON attempts(question_id);
CREATE INDEX idx_calls_room ON interview_calls(room_id, scheduled_for);
```

## `backend/.env.example`
```env
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/peerprep
JWT_SECRET=change-me-to-a-long-random-string

LIVEKIT_URL=ws://localhost:7880
LIVEKIT_API_KEY=devkey
LIVEKIT_API_SECRET=secretsecretsecretsecretsecret12

JUDGE0_URL=http://localhost:2358

INKLING_API_BASE=[https://integrate.api.nvidia.com/v1](https://integrate.api.nvidia.com/v1)
INKLING_API_KEY=your-api-key
INKLING_MODEL=inkling-2-mini
```

## `backend/requirements.txt`
```text
fastapi>=0.115.0
uvicorn[standard]>=0.30.0
pydantic>=2.8.0
pydantic-settings>=2.4.0
asyncpg>=0.29.0
httpx>=0.27.0
livekit-api>=0.7.0
PyJWT>=2.9.0
python-dotenv>=1.0.1
```

## `backend/app/evaluator.py`
```python
import json
import os
from typing import Any, Optional
import httpx

INKLING_API_BASE = os.getenv("INKLING_API_BASE", "[https://integrate.api.nvidia.com/v1](https://integrate.api.nvidia.com/v1)")
INKLING_API_KEY = os.getenv("INKLING_API_KEY", "")
INKLING_MODEL = os.getenv("INKLING_MODEL", "inkling-2-mini")


def compute_xp(
    round_type: str,
    overall_score: int,
    test_pass_pct: Optional[float],
    duration_sec: int,
    time_limit_sec: int,
) -> int:
    if round_type == "dsa" and test_pass_pct is not None:
        if test_pass_pct >= 1.0 and duration_sec <= time_limit_sec * 0.8:
            time_bonus = 1.0
        elif duration_sec <= time_limit_sec:
            time_bonus = 0.5
        else:
            time_bonus = 0.0
        return round((test_pass_pct * 50) + ((overall_score / 100.0) * 30) + (time_bonus * 20))
    return max(0, min(100, overall_score))


async def evaluate_attempt(
    round_type: str,
    title: str,
    prompt_md: str,
    rubric_notes: str,
    code_snapshot: str,
    notes_md: str,
    test_results: Optional[dict[str, Any]] = None,
    image_b64: Optional[str] = None,
) -> dict[str, Any]:
    """Calls inkling-2-mini with a tight JSON rubric schema and explicit token cap."""
    system_prompt = (
        "You are a concise technical interview evaluator. "
        "Return ONLY valid JSON with keys: "
        "overall_score (int 0-100), "
        "rubric_scores (object with 3-4 short keys mapped to int 0-100), "
        "feedback_md (short Markdown with Strengths, Improvements, Next Step). "
        "Do not repeat reasoning or output text outside the JSON object."
    )

    user_text = (
        f"Round: {round_type}\n"
        f"Title: {title}\n"
        f"Prompt:\n{prompt_md[:3000]}\n\n"
        f"Extra Rubric Notes: {rubric_notes or 'None'}\n"
        f"Submission Code:\n{code_snapshot[:6000]}\n\n"
        f"Notes/Response:\n{notes_md[:3000]}\n"
        f"Test Results: {json.dumps(test_results) if test_results else 'N/A'}"
    )

    content: list[dict[str, Any]] = [{"type": "text", "text": user_text}]
    if image_b64:
        content.append(
            {
                "type": "image_url",
                "image_url": {"url": f"data:image/png;base64,{image_b64}"},
            }
        )

    payload = {
        "model": INKLING_MODEL,
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": content},
        ],
        "max_tokens": 700,
        "temperature": 0.2,
    }

    async with httpx.AsyncClient(timeout=45.0) as client:
        resp = await client.post(
            f"{INKLING_API_BASE.rstrip('/')}/chat/completions",
            headers={"Authorization": f"Bearer {INKLING_API_KEY}"},
            json=payload,
        )
        resp.raise_for_status()
        raw = resp.json()["choices"][0]["message"]["content"].strip()

    if raw.startswith("```"):
        raw = raw.strip("`").removeprefix("json").strip()

    parsed = json.loads(raw)
    return {
        "model_name": INKLING_MODEL,
        "overall_score": max(0, min(100, int(parsed.get("overall_score", 0)))),
        "rubric_scores": parsed.get("rubric_scores", {}),
        "feedback_md": parsed.get("feedback_md", ""),
    }
```

## `backend/app/main.py`
```python
import datetime
import json
import os
import secrets
from contextlib import asynccontextmanager
from typing import Optional

import asyncpg
from fastapi import BackgroundTasks, FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from livekit import api as livekit_api
from pydantic import BaseModel, Field

from app.evaluator import compute_xp, evaluate_attempt

DATABASE_URL = os.getenv("DATABASE_URL", "postgresql://postgres:postgres@localhost:5432/peerprep")
LIVEKIT_API_KEY = os.getenv("LIVEKIT_API_KEY", "devkey")
LIVEKIT_API_SECRET = os.getenv("LIVEKIT_API_SECRET", "secretsecretsecretsecretsecret12")
GRACE_SEC = 15

db_pool: Optional[asyncpg.Pool] = None


@asynccontextmanager
async def lifespan(app: FastAPI):
    global db_pool
    db_pool = await asyncpg.create_pool(DATABASE_URL)
    yield
    if db_pool:
        await db_pool.close()


app = FastAPI(title="PeerPrep API", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class CreateRoomReq(BaseModel):
    name: str
    user_id: str


class JoinRoomReq(BaseModel):
    invite_code: str
    user_id: str


class CreateQuestionReq(BaseModel):
    created_by: str
    round_type: str = Field(pattern="^(dsa|machine_coding|system_design|behavioral)$")
    title: str
    prompt_md: str
    starter_code: str = ""
    language: str = "python"
    test_cases_json: list = []
    rubric_notes: str = ""
    time_limit_sec: int = 2700


class StartAttemptReq(BaseModel):
    solved_by: str


class SubmitAttemptReq(BaseModel):
    code_snapshot: str = ""
    notes_md: str = ""
    diagram_png_b64: Optional[str] = None
    ui_screenshot_b64: Optional[str] = None
    test_results_json: Optional[dict] = None


class ScheduleInterviewReq(BaseModel):
    created_by: str
    title: str
    scheduled_for: datetime.datetime
    duration_min: int = 45
    question_id: Optional[str] = None


class TokenReq(BaseModel):
    user_id: str
    user_name: str


@app.post("/api/rooms")
async def create_room(req: CreateRoomReq):
    invite_code = secrets.token_hex(4).upper()
    async with db_pool.acquire() as conn:
        room = await conn.fetchrow(
            "INSERT INTO rooms (name, invite_code) VALUES ($1, $2) RETURNING id, name, invite_code",
            req.name,
            invite_code,
        )
        await conn.execute(
            "INSERT INTO room_members (room_id, user_id) VALUES ($1, $2)",
            room["id"],
            req.user_id,
        )
    return dict(room)


@app.post("/api/rooms/join")
async def join_room(req: JoinRoomReq):
    async with db_pool.acquire() as conn:
        room = await conn.fetchrow(
            "SELECT id, name FROM rooms WHERE invite_code = $1", req.invite_code.upper()
        )
        if not room:
            raise HTTPException(404, "Room not found")
        count = await conn.fetchval(
            "SELECT COUNT(*) FROM room_members WHERE room_id = $1", room["id"]
        )
        exists = await conn.fetchval(
            "SELECT 1 FROM room_members WHERE room_id = $1 AND user_id = $2",
            room["id"],
            req.user_id,
        )
        if not exists and count >= 2:
            raise HTTPException(400, "Room is full (max 2 members)")
        if not exists:
            await conn.execute(
                "INSERT INTO room_members (room_id, user_id) VALUES ($1, $2)",
                room["id"],
                req.user_id,
            )
    return dict(room)


@app.post("/api/rooms/{room_id}/questions")
async def create_question(room_id: str, req: CreateQuestionReq):
    async with db_pool.acquire() as conn:
        row = await conn.fetchrow(
            """
            INSERT INTO questions (room_id, created_by, round_type, title, prompt_md,
                                   starter_code, language, test_cases_json, rubric_notes, time_limit_sec)
            VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,$10)
            RETURNING *
            """,
            room_id,
            req.created_by,
            req.round_type,
            req.title,
            req.prompt_md,
            req.starter_code,
            req.language,
            json.dumps(req.test_cases_json),
            req.rubric_notes,
            req.time_limit_sec,
        )
    return dict(row)


@app.get("/api/rooms/{room_id}/questions")
async def list_questions(room_id: str):
    async with db_pool.acquire() as conn:
        rows = await conn.fetch(
            "SELECT * FROM questions WHERE room_id = $1 ORDER BY created_at DESC", room_id
        )
    return [dict(r) for r in rows]


@app.post("/api/questions/{question_id}/attempts/start")
async def start_attempt(question_id: str, req: StartAttemptReq):
    async with db_pool.acquire() as conn:
        q = await conn.fetchrow(
            "SELECT id, time_limit_sec FROM questions WHERE id = $1", question_id
        )
        if not q:
            raise HTTPException(404, "Question not found")
        attempt = await conn.fetchrow(
            """
            INSERT INTO attempts (question_id, solved_by, status)
            VALUES ($1, $2, 'in_progress')
            RETURNING id, question_id, solved_by, status, started_at
            """,
            question_id,
            req.solved_by,
        )
    return {
        **dict(attempt),
        "time_limit_sec": q["time_limit_sec"],
        "remaining_sec": q["time_limit_sec"],
    }


async def run_ai_evaluation(attempt_id: str):
    async with db_pool.acquire() as conn:
        row = await conn.fetchrow(
            """
            SELECT a.*, q.round_type, q.title, q.prompt_md, q.rubric_notes,
                   q.time_limit_sec, q.created_by AS author_id
            FROM attempts a
            JOIN questions q ON q.id = a.question_id
            WHERE a.id = $1
            """,
            attempt_id,
        )
        if not row:
            return
        await conn.execute(
            "UPDATE attempts SET status = 'evaluating' WHERE id = $1", attempt_id
        )

        try:
            image_b64 = row["ui_screenshot_b64"] or row["diagram_png_b64"]
            test_results = (
                json.loads(row["test_results_json"])
                if isinstance(row["test_results_json"], str)
                else row["test_results_json"]
            )
            result = await evaluate_attempt(
                round_type=row["round_type"],
                title=row["title"],
                prompt_md=row["prompt_md"],
                rubric_notes=row["rubric_notes"] or "",
                code_snapshot=row["code_snapshot"] or "",
                notes_md=row["notes_md"] or "",
                test_results=test_results,
                image_b64=image_b64,
            )
            pass_pct = (
                test_results.get("pass_pct") if isinstance(test_results, dict) else None
            )
            xp = compute_xp(
                round_type=row["round_type"],
                overall_score=result["overall_score"],
                test_pass_pct=pass_pct,
                duration_sec=row["duration_sec"] or row["time_limit_sec"],
                time_limit_sec=row["time_limit_sec"],
            )
            await conn.execute(
                """
                INSERT INTO evaluations (attempt_id, model_name, rubric_scores_json, overall_score, xp_awarded, feedback_md)
                VALUES ($1, $2, $3::jsonb, $4, $5, $6)
                """,
                attempt_id,
                result["model_name"],
                json.dumps(result["rubric_scores"]),
                result["overall_score"],
                xp,
                result["feedback_md"],
            )
            await conn.execute(
                "UPDATE users SET xp_total = xp_total + $1 WHERE id = $2",
                xp,
                row["solved_by"],
            )
            if row["author_id"] != row["solved_by"]:
                await conn.execute(
                    "UPDATE users SET xp_total = xp_total + 15 WHERE id = $1",
                    row["author_id"],
                )
            await conn.execute(
                "UPDATE attempts SET status = 'evaluated' WHERE id = $1", attempt_id
            )
        except Exception:
            await conn.execute(
                "UPDATE attempts SET status = 'evaluation_failed' WHERE id = $1",
                attempt_id,
            )


@app.post("/api/attempts/{attempt_id}/submit")
async def submit_attempt(
    attempt_id: str, req: SubmitAttemptReq, background_tasks: BackgroundTasks
):
    now = datetime.datetime.now(datetime.timezone.utc)
    async with db_pool.acquire() as conn:
        row = await conn.fetchrow(
            """
            SELECT a.started_at, q.time_limit_sec
            FROM attempts a JOIN questions q ON q.id = a.question_id
            WHERE a.id = $1 AND a.status = 'in_progress'
            """,
            attempt_id,
        )
        if not row:
            raise HTTPException(404, "Active attempt not found")

        duration_sec = int((now - row["started_at"]).total_seconds())
        late = duration_sec > (row["time_limit_sec"] + GRACE_SEC)

        await conn.execute(
            """
            UPDATE attempts
            SET status = 'submitted', submitted_at = $2, duration_sec = $3,
                code_snapshot = $4, notes_md = $5,
                diagram_png_b64 = $6, ui_screenshot_b64 = $7,
                test_results_json = $8::jsonb
            WHERE id = $1
            """,
            attempt_id,
            now,
            duration_sec,
            req.code_snapshot,
            req.notes_md,
            req.diagram_png_b64,
            req.ui_screenshot_b64,
            json.dumps(req.test_results_json) if req.test_results_json else None,
        )

    background_tasks.add_task(run_ai_evaluation, attempt_id)
    return {
        "status": "submitted",
        "duration_sec": duration_sec,
        "late_submission": late,
    }


@app.get("/api/attempts/{attempt_id}/evaluation")
async def get_evaluation(attempt_id: str):
    async with db_pool.acquire() as conn:
        attempt = await conn.fetchrow(
            "SELECT status, duration_sec FROM attempts WHERE id = $1", attempt_id
        )
        if not attempt:
            raise HTTPException(404, "Attempt not found")
        ev = await conn.fetchrow(
            "SELECT * FROM evaluations WHERE attempt_id = $1", attempt_id
        )
    return {"attempt_status": attempt["status"], "evaluation": dict(ev) if ev else None}


@app.post("/api/rooms/{room_id}/interviews")
async def schedule_interview(room_id: str, req: ScheduleInterviewReq):
    lk_room = f"peerprep-{secrets.token_hex(6)}"
    async with db_pool.acquire() as conn:
        row = await conn.fetchrow(
            """
            INSERT INTO interview_calls (room_id, question_id, created_by, title,
                                         scheduled_for, duration_min, livekit_room_name)
            VALUES ($1,$2,$3,$4,$5,$6,$7)
            RETURNING *
            """,
            room_id,
            req.question_id,
            req.created_by,
            req.title,
            req.scheduled_for,
            req.duration_min,
            lk_room,
        )
    return dict(row)


@app.post("/api/interviews/{interview_id}/token")
async def get_livekit_token(interview_id: str, req: TokenReq):
    async with db_pool.acquire() as conn:
        call = await conn.fetchrow(
            "SELECT livekit_room_name, title FROM interview_calls WHERE id = $1",
            interview_id,
        )
        if not call:
            raise HTTPException(404, "Interview call not found")

    token = (
        livekit_api.AccessToken(LIVEKIT_API_KEY, LIVEKIT_API_SECRET)
        .with_identity(req.user_id)
        .with_name(req.user_name)
        .with_ttl(datetime.timedelta(hours=2))
        .with_grants(
            livekit_api.VideoGrants(room_join=True, room=call["livekit_room_name"])
        )
        .to_jwt()
    )
    return {
        "token": token,
        "room_name": call["livekit_room_name"],
        "title": call["title"],
    }
```

## `frontend/.env.example`
```env
VITE_API_URL=http://localhost:8000
VITE_LIVEKIT_URL=ws://localhost:7880
```

## `frontend/package.json`
```json
{
  "name": "peerprep-frontend",
  "private": true,
  "version": "0.1.0",
  "type": "module",
  "scripts": {
    "dev": "vite",
    "build": "vite build",
    "preview": "vite preview"
  },
  "dependencies": {
    "@codesandbox/sandpack-react": "^2.19.10",
    "@excalidraw/excalidraw": "^0.17.6",
    "@livekit/components-react": "^2.6.0",
    "@livekit/components-styles": "^1.1.0",
    "@monaco-editor/react": "^4.6.0",
    "livekit-client": "^2.5.0",
    "lucide-react": "^0.445.0",
    "react": "^18.3.1",
    "react-dom": "^18.3.1",
    "react-router-dom": "^6.26.2"
  },
  "devDependencies": {
    "@types/react": "^18.3.8",
    "@types/react-dom": "^18.3.0",
    "@vitejs/plugin-react": "^4.3.2",
    "autoprefixer": "^10.4.20",
    "postcss": "^8.4.47",
    "tailwindcss": "^3.4.13",
    "typescript": "^5.6.2",
    "vite": "^5.4.8"
  }
}
```

## `frontend/src/App.tsx`
```tsx
import { BrowserRouter, Routes, Route, Navigate, Link } from "react-router-dom";
import { CallTunnel } from "./pages/CallTunnel";

function Placeholder({ title }: { title: string }) {
  return (
    <div className="min-h-screen bg-[#0B0F17] text-[#F1F5F9] p-8">
      <h1 className="text-2xl font-semibold mb-2">{title}</h1>
      <p className="text-[#94A3B8]">
        Wire this view to the FastAPI endpoints in backend/app/main.py.
      </p>
    </div>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <nav className="h-14 border-b border-[#243047] bg-[#121826] px-6 flex items-center justify-between text-[#F1F5F9]">
        <div className="flex items-center gap-6">
          <span className="font-semibold tracking-tight text-[#38BDF8]">
            PeerPrep
          </span>
          <Link className="text-sm text-[#94A3B8] hover:text-white" to="/rooms/demo">
            Question Hub
          </Link>
          <Link className="text-sm text-[#94A3B8] hover:text-white" to="/interviews">
            Interviews
          </Link>
        </div>
        <div className="text-xs font-mono bg-[#1A2235] border border-[#243047] px-3 py-1 rounded-full">
          Dual-Role Workspace
        </div>
      </nav>

      <Routes>
        <Route path="/" element={<Navigate replace to="/rooms/demo" />} />
        <Route path="/rooms/:roomId" element={<Placeholder title="Async Question Hub" />} />
        <Route path="/rooms/:roomId/questions/new" element={<Placeholder title="Question Builder" />} />
        <Route path="/attempts/:attemptId" element={<Placeholder title="Round Attempt Workspace" />} />
        <Route path="/attempts/:attemptId/report" element={<Placeholder title="AI Evaluation Report" />} />
        <Route path="/interviews" element={<Placeholder title="Face-to-Face Interview Scheduler" />} />
        <Route path="/call/:sessionId" element={<CallTunnel />} />
      </Routes>
    </BrowserRouter>
  );
}
```

## `frontend/src/pages/CallTunnel.tsx`
```tsx
import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { LiveKitRoom, VideoConference } from "@livekit/components-react";
import "@livekit/components-styles";

const API_URL = import.meta.env.VITE_API_URL || "http://localhost:8000";
const LIVEKIT_URL = import.meta.env.VITE_LIVEKIT_URL || "ws://localhost:7880";

export function CallTunnel() {
  const { sessionId } = useParams<{ sessionId: string }>();
  const [token, setToken] = useState<string>("");
  const [error, setError] = useState<string>("");

  useEffect(() => {
    if (!sessionId) return;
    fetch(`${API_URL}/api/interviews/${sessionId}/token`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        user_id: "demo-user-id",
        user_name: "PeerPrep Member",
      }),
    })
      .then((res) => {
        if (!res.ok) throw new Error("Failed to fetch LiveKit token");
        return res.json();
      })
      .then((data) => setToken(data.token))
      .catch((err) => setError(err.message));
  }, [sessionId]);

  if (error) {
    return (
      <div className="h-[calc(100vh-3.5rem)] bg-[#0B0F17] text-[#EF4444] flex items-center justify-center">
        {error}
      </div>
    );
  }

  if (!token) {
    return (
      <div className="h-[calc(100vh-3.5rem)] bg-[#0B0F17] text-[#94A3B8] flex items-center justify-center">
        Connecting to face-to-face tunnel...
      </div>
    );
  }

  return (
    <div className="h-[calc(100vh-3.5rem)] bg-[#0B0F17]" data-lk-theme="default">
      <LiveKitRoom
        token={token}
        serverUrl={LIVEKIT_URL}
        audio={true}
        video={true}
        style={{ height: "100%" }}
      >
        <VideoConference />
      </LiveKitRoom>
    </div>
  );
}
```