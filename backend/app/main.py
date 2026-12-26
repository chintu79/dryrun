import asyncio
import datetime
import json
import secrets
import uuid
from contextlib import asynccontextmanager
from typing import Any, Literal, Optional

import asyncpg
from fastapi import BackgroundTasks, Depends, FastAPI, HTTPException, Query, status
from fastapi.middleware.cors import CORSMiddleware
from livekit import api as livekit_api
from pydantic import BaseModel, EmailStr, Field

from app.auth import (
    create_access_token,
    ensure_room_member,
    get_current_user_id,
    hash_password,
    verify_password,
)
from app.config import settings
from app.evaluator import compute_xp, evaluate_attempt
from app.judge0 import run_test_cases
from app.llm import LLMConfig, mask_api_key, resolve_llm_config, test_llm_connection
from app.question_ai import AssistTarget, generate_question_content

RoundType = Literal["dsa", "machine_coding", "system_design", "behavioral"]
SupportedLanguage = Literal["python", "javascript", "typescript", "cpp", "java"]

db_pool: Optional[asyncpg.Pool] = None


def _serialize_value(val: Any) -> Any:
    if isinstance(val, uuid.UUID):
        return str(val)
    if isinstance(val, (datetime.datetime, datetime.date)):
        return val.isoformat()
    return val


def row_to_dict(row: asyncpg.Record) -> dict[str, Any]:
    out = {k: _serialize_value(v) for k, v in dict(row).items()}
    for json_field in ("test_cases_json", "test_results_json", "rubric_scores_json"):
        if json_field in out and isinstance(out[json_field], str):
            try:
                out[json_field] = json.loads(out[json_field])
            except json.JSONDecodeError:
                pass
    return out


def _utc_now() -> datetime.datetime:
    return datetime.datetime.now(datetime.timezone.utc)


def _compute_remaining_sec(started_at: datetime.datetime, time_limit_sec: int, now: datetime.datetime) -> int:
    elapsed = (now - started_at).total_seconds()
    return max(0, int(round(time_limit_sec - elapsed)))


def _parse_uuid(value: str, label: str = "id") -> str:
    try:
        return str(uuid.UUID(value))
    except ValueError as exc:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, f"Invalid {label}") from exc


def get_pool() -> asyncpg.Pool:
    if db_pool is None:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Database unavailable")
    return db_pool


@asynccontextmanager
async def lifespan(_app: FastAPI):
    global db_pool
    db_pool = await asyncpg.create_pool(settings.database_url, min_size=1, max_size=10)
    # Ensure BYOP AI provider columns exist on existing databases
    async with db_pool.acquire() as conn:
        await conn.execute(
            """
            ALTER TABLE users
                ADD COLUMN IF NOT EXISTS ai_provider_label TEXT NOT NULL DEFAULT '',
                ADD COLUMN IF NOT EXISTS ai_api_base TEXT NOT NULL DEFAULT '',
                ADD COLUMN IF NOT EXISTS ai_model TEXT NOT NULL DEFAULT '',
                ADD COLUMN IF NOT EXISTS ai_api_key TEXT NOT NULL DEFAULT ''
            """
        )
    yield
    if db_pool:
        await db_pool.close()
        db_pool = None


app = FastAPI(title="PeerPrep API", version="0.1.0", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ---------------------------------------------------------------------------
# Request / Response Models
# ---------------------------------------------------------------------------


class SignupReq(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    email: EmailStr
    password: str = Field(min_length=6, max_length=128)


class LoginReq(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=128)


class CreateRoomReq(BaseModel):
    name: str = Field(min_length=1, max_length=120)


class JoinRoomReq(BaseModel):
    invite_code: str = Field(min_length=4, max_length=16)


class TestCaseItem(BaseModel):
    input: str = ""
    expected_output: str = ""
    is_hidden: bool = False


class CreateQuestionReq(BaseModel):
    round_type: RoundType
    title: str = Field(min_length=1, max_length=200)
    prompt_md: str = Field(min_length=1)
    starter_code: str = ""
    language: SupportedLanguage = "python"
    test_cases_json: list[TestCaseItem] = Field(default_factory=list)
    rubric_notes: str = ""
    time_limit_sec: int = Field(default=2700, ge=60, le=14400)


class UpdateQuestionReq(BaseModel):
    round_type: Optional[RoundType] = None
    title: Optional[str] = Field(default=None, min_length=1, max_length=200)
    prompt_md: Optional[str] = Field(default=None, min_length=1)
    starter_code: Optional[str] = None
    language: Optional[SupportedLanguage] = None
    test_cases_json: Optional[list[TestCaseItem]] = None
    rubric_notes: Optional[str] = None
    time_limit_sec: Optional[int] = Field(default=None, ge=60, le=14400)


class ArchiveQuestionReq(BaseModel):
    is_archived: bool


class AutosaveAttemptReq(BaseModel):
    code_snapshot: Optional[str] = None
    language: Optional[SupportedLanguage] = None
    notes_md: Optional[str] = None


class SubmitAttemptReq(BaseModel):
    code_snapshot: str = ""
    language: Optional[SupportedLanguage] = None
    notes_md: str = ""
    diagram_png_b64: Optional[str] = None
    ui_screenshot_b64: Optional[str] = None
    test_results_json: Optional[dict[str, Any]] = None


class RunTestsReq(BaseModel):
    code_snapshot: str = ""
    language: Optional[SupportedLanguage] = None


class ScheduleInterviewReq(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    scheduled_for: datetime.datetime
    duration_min: int = Field(default=45, ge=15, le=240)
    question_id: Optional[str] = None


class UpdateInterviewReq(BaseModel):
    title: Optional[str] = Field(default=None, min_length=1, max_length=200)
    scheduled_for: Optional[datetime.datetime] = None
    duration_min: Optional[int] = Field(default=None, ge=15, le=240)
    question_id: Optional[str] = None
    status: Optional[Literal["scheduled", "live", "completed", "cancelled"]] = None


class QuestionAiAssistReq(BaseModel):
    target: AssistTarget = "all"
    round_type: RoundType
    title: str = ""
    language: SupportedLanguage = "python"
    prompt_md: str = ""
    starter_code: str = ""
    test_cases_json: list[TestCaseItem] = Field(default_factory=list)
    instructions: str = ""


class UpdateProfileReq(BaseModel):
    name: str = Field(min_length=1, max_length=100)


class AiSettingsReq(BaseModel):
    ai_provider_label: str = Field(default="", max_length=60)
    ai_api_base: str = Field(default="", max_length=300)
    ai_model: str = Field(default="", max_length=150)
    # Optional: omit or leave blank to keep the currently saved key
    ai_api_key: Optional[str] = Field(default=None, max_length=500)


# ---------------------------------------------------------------------------
# Health
# ---------------------------------------------------------------------------


@app.get("/api/health")
async def health():
    try:
        async with get_pool().acquire() as conn:
            await conn.fetchval("SELECT 1")
        return {"status": "ok", "db": "connected", "server_now": _utc_now().isoformat()}
    except Exception as exc:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, f"Unhealthy: {exc}") from exc


# ---------------------------------------------------------------------------
# Auth & Profile (FR-1)
# ---------------------------------------------------------------------------


async def _fetch_profile(conn: asyncpg.Connection, user_id: str) -> dict[str, Any]:
    user = await conn.fetchrow(
        """
        SELECT id, name, email, xp_total, streak_count, last_active_date,
               ai_provider_label, ai_api_base, ai_model, ai_api_key, created_at
        FROM users WHERE id = $1::uuid
        """,
        user_id,
    )
    if not user:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "User not found")

    avg_rows = await conn.fetch(
        """
        SELECT q.round_type, ROUND(AVG(e.overall_score))::int AS avg_score, COUNT(*)::int AS count
        FROM evaluations e
        JOIN attempts a ON a.id = e.attempt_id
        JOIN questions q ON q.id = a.question_id
        WHERE a.solved_by = $1::uuid
        GROUP BY q.round_type
        """,
        user_id,
    )
    profile = row_to_dict(user)
    raw_key = profile.pop("ai_api_key", "") or ""
    profile["ai_api_key_set"] = bool(raw_key.strip())
    profile["ai_api_key_masked"] = mask_api_key(raw_key)
    profile["round_averages"] = {
        r["round_type"]: {"avg_score": r["avg_score"], "count": r["count"]} for r in avg_rows
    }
    return profile


def _format_ai_settings_row(row: asyncpg.Record) -> dict[str, Any]:
    raw_key = row["ai_api_key"] or ""
    has_user_cfg = bool(
        (row["ai_api_base"] or "").strip()
        and (row["ai_model"] or "").strip()
        and raw_key.strip()
    )
    return {
        "ai_provider_label": row["ai_provider_label"] or "",
        "ai_api_base": row["ai_api_base"] or "",
        "ai_model": row["ai_model"] or "",
        "ai_api_key_set": bool(raw_key.strip()),
        "ai_api_key_masked": mask_api_key(raw_key),
        "active_source": "user" if has_user_cfg else "server",
        "server_default_model": settings.inkling_model if settings.inkling_api_key.strip() else "",
    }


@app.post("/api/auth/signup", status_code=status.HTTP_201_CREATED)
async def signup(req: SignupReq):
    email = req.email.lower().strip()
    pw_hash = hash_password(req.password)
    async with get_pool().acquire() as conn:
        existing = await conn.fetchval("SELECT 1 FROM users WHERE email = $1", email)
        if existing:
            raise HTTPException(status.HTTP_409_CONFLICT, "An account with this email already exists")
        user = await conn.fetchrow(
            """
            INSERT INTO users (name, email, password_hash)
            VALUES ($1, $2, $3)
            RETURNING id
            """,
            req.name.strip(),
            email,
            pw_hash,
        )
        user_id = str(user["id"])
        profile = await _fetch_profile(conn, user_id)
    token = create_access_token(user_id, email)
    return {"token": token, "user": profile}


@app.post("/api/auth/login")
async def login(req: LoginReq):
    email = req.email.lower().strip()
    async with get_pool().acquire() as conn:
        user = await conn.fetchrow(
            "SELECT id, email, password_hash FROM users WHERE email = $1",
            email,
        )
        if not user or not verify_password(req.password, user["password_hash"]):
            raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid email or password")
        user_id = str(user["id"])
        profile = await _fetch_profile(conn, user_id)
    token = create_access_token(user_id, email)
    return {"token": token, "user": profile}


@app.get("/api/auth/me")
async def get_me(user_id: str = Depends(get_current_user_id)):
    async with get_pool().acquire() as conn:
        return await _fetch_profile(conn, user_id)


# ---------------------------------------------------------------------------
# User Profile, History & BYOP AI Provider Settings
# ---------------------------------------------------------------------------


@app.patch("/api/users/me")
async def update_my_profile(
    req: UpdateProfileReq,
    user_id: str = Depends(get_current_user_id),
):
    async with get_pool().acquire() as conn:
        await conn.execute(
            "UPDATE users SET name = $2 WHERE id = $1::uuid",
            user_id,
            req.name.strip(),
        )
        return await _fetch_profile(conn, user_id)


@app.get("/api/users/me/ai-settings")
async def get_my_ai_settings(user_id: str = Depends(get_current_user_id)):
    async with get_pool().acquire() as conn:
        row = await conn.fetchrow(
            """
            SELECT ai_provider_label, ai_api_base, ai_model, ai_api_key
            FROM users WHERE id = $1::uuid
            """,
            user_id,
        )
        if not row:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "User not found")
    return _format_ai_settings_row(row)


@app.put("/api/users/me/ai-settings")
async def update_my_ai_settings(
    req: AiSettingsReq,
    user_id: str = Depends(get_current_user_id),
):
    label = req.ai_provider_label.strip()
    api_base = req.ai_api_base.strip()
    model = req.ai_model.strip()
    new_key = req.ai_api_key.strip() if req.ai_api_key is not None else None

    async with get_pool().acquire() as conn:
        if new_key:
            row = await conn.fetchrow(
                """
                UPDATE users
                SET ai_provider_label = $2, ai_api_base = $3, ai_model = $4, ai_api_key = $5
                WHERE id = $1::uuid
                RETURNING ai_provider_label, ai_api_base, ai_model, ai_api_key
                """,
                user_id,
                label,
                api_base,
                model,
                new_key,
            )
        else:
            row = await conn.fetchrow(
                """
                UPDATE users
                SET ai_provider_label = $2, ai_api_base = $3, ai_model = $4
                WHERE id = $1::uuid
                RETURNING ai_provider_label, ai_api_base, ai_model, ai_api_key
                """,
                user_id,
                label,
                api_base,
                model,
            )
        if not row:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "User not found")
    return _format_ai_settings_row(row)


@app.delete("/api/users/me/ai-settings")
async def clear_my_ai_settings(user_id: str = Depends(get_current_user_id)):
    async with get_pool().acquire() as conn:
        row = await conn.fetchrow(
            """
            UPDATE users
            SET ai_provider_label = '', ai_api_base = '', ai_model = '', ai_api_key = ''
            WHERE id = $1::uuid
            RETURNING ai_provider_label, ai_api_base, ai_model, ai_api_key
            """,
            user_id,
        )
        if not row:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "User not found")
    return _format_ai_settings_row(row)


@app.post("/api/users/me/ai-settings/test")
async def test_my_ai_settings(
    req: AiSettingsReq,
    user_id: str = Depends(get_current_user_id),
):
    async with get_pool().acquire() as conn:
        existing = await conn.fetchrow(
            "SELECT ai_api_base, ai_model, ai_api_key FROM users WHERE id = $1::uuid",
            user_id,
        )
    api_base = req.ai_api_base.strip() or (existing["ai_api_base"] if existing else "")
    model = req.ai_model.strip() or (existing["ai_model"] if existing else "")
    api_key = (
        req.ai_api_key.strip()
        if req.ai_api_key and req.ai_api_key.strip()
        else (existing["ai_api_key"] if existing else "")
    )
    try:
        return await test_llm_connection(
            LLMConfig(api_base=api_base, api_key=api_key, model=model, source="user")
        )
    except Exception as exc:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            f"Connection test failed: {exc}",
        ) from exc


@app.get("/api/users/me/history")
async def get_my_history(user_id: str = Depends(get_current_user_id)):
    async with get_pool().acquire() as conn:
        rows = await conn.fetch(
            """
            SELECT a.id, a.question_id, a.solved_by, a.status, a.started_at,
                   a.submitted_at, a.duration_sec, a.late_submission,
                   q.title AS question_title, q.round_type, q.time_limit_sec,
                   r.id AS room_id, r.name AS room_name,
                   u.name AS solver_name,
                   e.overall_score, e.xp_awarded, e.model_name
            FROM attempts a
            JOIN questions q ON q.id = a.question_id
            JOIN rooms r ON r.id = q.room_id
            JOIN room_members rm ON rm.room_id = r.id AND rm.user_id = $1::uuid
            JOIN users u ON u.id = a.solved_by
            LEFT JOIN evaluations e ON e.attempt_id = a.id
            WHERE a.solved_by = $1::uuid
            ORDER BY COALESCE(a.submitted_at, a.started_at) DESC
            LIMIT 100
            """,
            user_id,
        )
    return [row_to_dict(r) for r in rows]


# ---------------------------------------------------------------------------
# 2-Person Rooms (FR-2)
# ---------------------------------------------------------------------------


@app.get("/api/rooms")
async def list_rooms(user_id: str = Depends(get_current_user_id)):
    async with get_pool().acquire() as conn:
        rows = await conn.fetch(
            """
            SELECT r.id, r.name, r.invite_code, r.created_at,
                   (SELECT COUNT(*)::int FROM room_members rm2 WHERE rm2.room_id = r.id) AS member_count,
                   (SELECT COUNT(*)::int FROM questions q WHERE q.room_id = r.id AND NOT q.is_archived) AS question_count
            FROM rooms r
            JOIN room_members rm ON rm.room_id = r.id
            WHERE rm.user_id = $1::uuid
            ORDER BY r.created_at DESC
            """,
            user_id,
        )
    return [row_to_dict(r) for r in rows]


@app.post("/api/rooms", status_code=status.HTTP_201_CREATED)
async def create_room(req: CreateRoomReq, user_id: str = Depends(get_current_user_id)):
    async with get_pool().acquire() as conn:
        async with conn.transaction():
            invite_code = ""
            for _ in range(10):
                candidate = secrets.token_hex(4).upper()
                exists = await conn.fetchval("SELECT 1 FROM rooms WHERE invite_code = $1", candidate)
                if not exists:
                    invite_code = candidate
                    break
            if not invite_code:
                raise HTTPException(status.HTTP_500_INTERNAL_SERVER_ERROR, "Could not generate invite code")
            room = await conn.fetchrow(
                "INSERT INTO rooms (name, invite_code) VALUES ($1, $2) RETURNING id, name, invite_code, created_at",
                req.name.strip(),
                invite_code,
            )
            await conn.execute(
                "INSERT INTO room_members (room_id, user_id) VALUES ($1, $2::uuid)",
                room["id"],
                user_id,
            )
    result = row_to_dict(room)
    result["member_count"] = 1
    result["question_count"] = 0
    return result


@app.post("/api/rooms/join")
async def join_room(req: JoinRoomReq, user_id: str = Depends(get_current_user_id)):
    code = req.invite_code.strip().upper()
    async with get_pool().acquire() as conn:
        async with conn.transaction():
            room = await conn.fetchrow(
                "SELECT id, name, invite_code, created_at FROM rooms WHERE invite_code = $1 FOR UPDATE",
                code,
            )
            if not room:
                raise HTTPException(status.HTTP_404_NOT_FOUND, "Room not found for that invite code")
            exists = await conn.fetchval(
                "SELECT 1 FROM room_members WHERE room_id = $1 AND user_id = $2::uuid",
                room["id"],
                user_id,
            )
            if not exists:
                count = await conn.fetchval(
                    "SELECT COUNT(*) FROM room_members WHERE room_id = $1",
                    room["id"],
                )
                if count >= 2:
                    raise HTTPException(status.HTTP_400_BAD_REQUEST, "Room is full (max 2 members)")
                await conn.execute(
                    "INSERT INTO room_members (room_id, user_id) VALUES ($1, $2::uuid)",
                    room["id"],
                    user_id,
                )
    return row_to_dict(room)


@app.get("/api/rooms/{room_id}")
async def get_room(room_id: str, user_id: str = Depends(get_current_user_id)):
    room_id = _parse_uuid(room_id, "room_id")
    async with get_pool().acquire() as conn:
        await ensure_room_member(conn, room_id, user_id)
        room = await conn.fetchrow(
            "SELECT id, name, invite_code, created_at FROM rooms WHERE id = $1::uuid",
            room_id,
        )
        if not room:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Room not found")
        members = await conn.fetch(
            """
            SELECT u.id, u.name, u.email, u.xp_total, u.streak_count, rm.joined_at
            FROM room_members rm
            JOIN users u ON u.id = rm.user_id
            WHERE rm.room_id = $1::uuid
            ORDER BY rm.joined_at ASC
            """,
            room_id,
        )
    data = row_to_dict(room)
    data["members"] = [row_to_dict(m) for m in members]
    return data


# ---------------------------------------------------------------------------
# AI Question Authoring Assistant
# ---------------------------------------------------------------------------


@app.post("/api/ai/questions/assist")
async def ai_question_assist(
    req: QuestionAiAssistReq,
    user_id: str = Depends(get_current_user_id),
):
    async with get_pool().acquire() as conn:
        user_row = await conn.fetchrow(
            "SELECT ai_api_base, ai_model, ai_api_key FROM users WHERE id = $1::uuid",
            user_id,
        )
    llm_cfg = resolve_llm_config(dict(user_row) if user_row else None)
    try:
        return await generate_question_content(
            target=req.target,
            round_type=req.round_type,
            title=req.title,
            language=req.language,
            prompt_md=req.prompt_md,
            starter_code=req.starter_code,
            test_cases=[tc.model_dump() for tc in req.test_cases_json],
            instructions=req.instructions,
            llm_config=llm_cfg,
        )
    except Exception as exc:
        raise HTTPException(
            status.HTTP_502_BAD_GATEWAY,
            f"AI assistant failed: {exc}",
        ) from exc


# ---------------------------------------------------------------------------
# Question Hub (FR-3)
# ---------------------------------------------------------------------------


@app.get("/api/rooms/{room_id}/questions")
async def list_questions(
    room_id: str,
    round_type: Optional[RoundType] = Query(default=None),
    include_archived: bool = Query(default=False),
    user_id: str = Depends(get_current_user_id),
):
    room_id = _parse_uuid(room_id, "room_id")
    async with get_pool().acquire() as conn:
        await ensure_room_member(conn, room_id, user_id)

        conditions = ["q.room_id = $1::uuid"]
        params: list[Any] = [room_id, user_id]
        if not include_archived:
            conditions.append("q.is_archived = FALSE")
        if round_type:
            params.append(round_type)
            conditions.append(f"q.round_type = ${len(params)}")

        where_clause = " AND ".join(conditions)
        rows = await conn.fetch(
            f"""
            SELECT q.*,
                   u.name AS author_name,
                   la.id AS my_latest_attempt_id,
                   la.status AS my_latest_attempt_status,
                   la.started_at AS my_latest_attempt_started_at,
                   le.overall_score AS my_latest_score,
                   le.xp_awarded AS my_latest_xp,
                   pa.id AS partner_latest_attempt_id,
                   pa.status AS partner_latest_attempt_status,
                   pu.name AS partner_name,
                   pe.overall_score AS partner_latest_score,
                   pe.xp_awarded AS partner_latest_xp
            FROM questions q
            JOIN users u ON u.id = q.created_by
            LEFT JOIN LATERAL (
                SELECT a.id, a.status, a.started_at
                FROM attempts a
                WHERE a.question_id = q.id AND a.solved_by = $2::uuid
                ORDER BY (a.status = 'in_progress') DESC, a.started_at DESC
                LIMIT 1
            ) la ON TRUE
            LEFT JOIN evaluations le ON le.attempt_id = la.id
            LEFT JOIN LATERAL (
                SELECT a.id, a.status, a.solved_by
                FROM attempts a
                WHERE a.question_id = q.id AND a.solved_by <> $2::uuid
                ORDER BY (a.status = 'in_progress') DESC, a.started_at DESC
                LIMIT 1
            ) pa ON TRUE
            LEFT JOIN users pu ON pu.id = pa.solved_by
            LEFT JOIN evaluations pe ON pe.attempt_id = pa.id
            WHERE {where_clause}
            ORDER BY q.is_archived ASC, q.created_at DESC
            """,
            *params,
        )

    result = []
    for r in rows:
        d = row_to_dict(r)
        # Hide hidden test case contents from list payload
        if isinstance(d.get("test_cases_json"), list):
            d["test_case_count"] = len(d["test_cases_json"])
            d["test_cases_json"] = [tc for tc in d["test_cases_json"] if not tc.get("is_hidden")]
        else:
            d["test_case_count"] = 0
        result.append(d)
    return result


@app.post("/api/rooms/{room_id}/questions", status_code=status.HTTP_201_CREATED)
async def create_question(
    room_id: str,
    req: CreateQuestionReq,
    user_id: str = Depends(get_current_user_id),
):
    room_id = _parse_uuid(room_id, "room_id")
    async with get_pool().acquire() as conn:
        await ensure_room_member(conn, room_id, user_id)
        row = await conn.fetchrow(
            """
            INSERT INTO questions (
                room_id, created_by, round_type, title, prompt_md,
                starter_code, language, test_cases_json, rubric_notes, time_limit_sec
            )
            VALUES ($1::uuid, $2::uuid, $3, $4, $5, $6, $7, $8::jsonb, $9, $10)
            RETURNING *
            """,
            room_id,
            user_id,
            req.round_type,
            req.title.strip(),
            req.prompt_md,
            req.starter_code,
            req.language,
            json.dumps([tc.model_dump() for tc in req.test_cases_json]),
            req.rubric_notes,
            req.time_limit_sec,
        )
    return row_to_dict(row)


@app.get("/api/questions/{question_id}")
async def get_question(question_id: str, user_id: str = Depends(get_current_user_id)):
    question_id = _parse_uuid(question_id, "question_id")
    async with get_pool().acquire() as conn:
        row = await conn.fetchrow(
            """
            SELECT q.*, u.name AS author_name
            FROM questions q
            JOIN users u ON u.id = q.created_by
            WHERE q.id = $1::uuid
            """,
            question_id,
        )
        if not row:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Question not found")
        await ensure_room_member(conn, str(row["room_id"]), user_id)
    return row_to_dict(row)


@app.patch("/api/questions/{question_id}")
async def update_question(
    question_id: str,
    req: UpdateQuestionReq,
    user_id: str = Depends(get_current_user_id),
):
    question_id = _parse_uuid(question_id, "question_id")
    updates = req.model_dump(exclude_unset=True)
    if not updates:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "No fields to update")

    async with get_pool().acquire() as conn:
        existing = await conn.fetchrow("SELECT room_id FROM questions WHERE id = $1::uuid", question_id)
        if not existing:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Question not found")
        await ensure_room_member(conn, str(existing["room_id"]), user_id)

        set_parts: list[str] = ["updated_at = NOW()"]
        params: list[Any] = [question_id]
        for key, value in updates.items():
            if key == "title" and value is not None:
                value = value.strip()
            if key == "test_cases_json":
                params.append(json.dumps([tc.model_dump() if hasattr(tc, "model_dump") else tc for tc in value]))
                set_parts.append(f"{key} = ${len(params)}::jsonb")
            else:
                params.append(value)
                set_parts.append(f"{key} = ${len(params)}")

        row = await conn.fetchrow(
            f"UPDATE questions SET {', '.join(set_parts)} WHERE id = $1::uuid RETURNING *",
            *params,
        )
    return row_to_dict(row)


@app.post("/api/questions/{question_id}/archive")
async def archive_question(
    question_id: str,
    req: ArchiveQuestionReq,
    user_id: str = Depends(get_current_user_id),
):
    question_id = _parse_uuid(question_id, "question_id")
    async with get_pool().acquire() as conn:
        existing = await conn.fetchrow("SELECT room_id FROM questions WHERE id = $1::uuid", question_id)
        if not existing:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Question not found")
        await ensure_room_member(conn, str(existing["room_id"]), user_id)
        row = await conn.fetchrow(
            "UPDATE questions SET is_archived = $2, updated_at = NOW() WHERE id = $1::uuid RETURNING *",
            question_id,
            req.is_archived,
        )
    return row_to_dict(row)


# ---------------------------------------------------------------------------
# Async Attempt & Server-Authoritative Timer (FR-4)
# ---------------------------------------------------------------------------


@app.post("/api/questions/{question_id}/attempts/start")
async def start_or_resume_attempt(
    question_id: str,
    user_id: str = Depends(get_current_user_id),
):
    question_id = _parse_uuid(question_id, "question_id")
    now = _utc_now()
    async with get_pool().acquire() as conn:
        q = await conn.fetchrow(
            "SELECT id, room_id, created_by, time_limit_sec, starter_code, language, is_archived FROM questions WHERE id = $1::uuid",
            question_id,
        )
        if not q:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Question not found")
        await ensure_room_member(conn, str(q["room_id"]), user_id)
        if str(q["created_by"]) == user_id:
            raise HTTPException(
                status.HTTP_403_FORBIDDEN,
                "You authored this question — only your partner can solve it.",
            )

        existing = await conn.fetchrow(
            """
            SELECT * FROM attempts
            WHERE question_id = $1::uuid AND solved_by = $2::uuid AND status = 'in_progress'
            LIMIT 1
            """,
            question_id,
            user_id,
        )
        if existing:
            resumed = True
            attempt = existing
        else:
            if q["is_archived"]:
                raise HTTPException(status.HTTP_400_BAD_REQUEST, "Cannot start a new attempt on an archived question")
            resumed = False
            attempt = await conn.fetchrow(
                """
                INSERT INTO attempts (question_id, solved_by, status, code_snapshot, language)
                VALUES ($1::uuid, $2::uuid, 'in_progress', $3, $4)
                RETURNING *
                """,
                question_id,
                user_id,
                q["starter_code"],
                q["language"],
            )

    data = row_to_dict(attempt)
    data["resumed"] = resumed
    data["time_limit_sec"] = q["time_limit_sec"]
    data["grace_sec"] = settings.grace_sec
    data["server_now"] = now.isoformat()
    data["remaining_sec"] = _compute_remaining_sec(attempt["started_at"], q["time_limit_sec"], now)
    return data


@app.get("/api/attempts/{attempt_id}")
async def get_attempt(attempt_id: str, user_id: str = Depends(get_current_user_id)):
    attempt_id = _parse_uuid(attempt_id, "attempt_id")
    now = _utc_now()
    async with get_pool().acquire() as conn:
        row = await conn.fetchrow(
            """
            SELECT a.*,
                   q.room_id, q.round_type, q.title, q.prompt_md, q.starter_code,
                   q.language AS question_language, q.test_cases_json,
                   q.rubric_notes, q.time_limit_sec, q.created_by AS question_author_id,
                   u.name AS solver_name
            FROM attempts a
            JOIN questions q ON q.id = a.question_id
            JOIN users u ON u.id = a.solved_by
            WHERE a.id = $1::uuid
            """,
            attempt_id,
        )
        if not row:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Attempt not found")
        await ensure_room_member(conn, str(row["room_id"]), user_id)

        ev = await conn.fetchrow(
            "SELECT * FROM evaluations WHERE attempt_id = $1::uuid",
            attempt_id,
        )

    data = row_to_dict(row)
    # Only expose public test cases during an active attempt
    if isinstance(data.get("test_cases_json"), list):
        data["public_test_cases"] = [tc for tc in data["test_cases_json"] if not tc.get("is_hidden")]
        data["hidden_test_count"] = sum(1 for tc in data["test_cases_json"] if tc.get("is_hidden"))
        del data["test_cases_json"]
    else:
        data["public_test_cases"] = []
        data["hidden_test_count"] = 0

    data["grace_sec"] = settings.grace_sec
    data["server_now"] = now.isoformat()
    data["remaining_sec"] = _compute_remaining_sec(row["started_at"], row["time_limit_sec"], now)
    data["evaluation"] = row_to_dict(ev) if ev else None
    return data


@app.patch("/api/attempts/{attempt_id}")
async def autosave_attempt(
    attempt_id: str,
    req: AutosaveAttemptReq,
    user_id: str = Depends(get_current_user_id),
):
    attempt_id = _parse_uuid(attempt_id, "attempt_id")
    updates = req.model_dump(exclude_unset=True)
    now = _utc_now()

    async with get_pool().acquire() as conn:
        row = await conn.fetchrow(
            """
            SELECT a.solved_by, a.status, a.started_at, q.room_id, q.time_limit_sec
            FROM attempts a
            JOIN questions q ON q.id = a.question_id
            WHERE a.id = $1::uuid
            """,
            attempt_id,
        )
        if not row:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Attempt not found")
        await ensure_room_member(conn, str(row["room_id"]), user_id)
        if str(row["solved_by"]) != user_id:
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Only the attempt owner can edit this draft")
        if row["status"] != "in_progress":
            raise HTTPException(status.HTTP_409_CONFLICT, "Attempt is already submitted")

        if updates:
            set_parts = ["updated_at = NOW()"]
            params: list[Any] = [attempt_id]
            for key, value in updates.items():
                params.append(value)
                set_parts.append(f"{key} = ${len(params)}")
            await conn.execute(
                f"UPDATE attempts SET {', '.join(set_parts)} WHERE id = $1::uuid",
                *params,
            )

    return {
        "saved": True,
        "updated_at": now.isoformat(),
        "server_now": now.isoformat(),
        "remaining_sec": _compute_remaining_sec(row["started_at"], row["time_limit_sec"], now),
    }


async def _update_user_streak(conn: asyncpg.Connection, user_id: str) -> None:
    today = datetime.date.today()
    row = await conn.fetchrow(
        "SELECT streak_count, last_active_date FROM users WHERE id = $1::uuid FOR UPDATE",
        user_id,
    )
    if not row:
        return
    last_date: Optional[datetime.date] = row["last_active_date"]
    streak = int(row["streak_count"] or 0)
    if last_date == today:
        return
    if last_date == today - datetime.timedelta(days=1):
        streak += 1
    else:
        streak = 1
    await conn.execute(
        "UPDATE users SET streak_count = $2, last_active_date = $3 WHERE id = $1::uuid",
        user_id,
        streak,
        today,
    )


async def run_ai_evaluation(attempt_id: str) -> None:
    """Background worker: runs inkling-2-mini with 3x exponential backoff retries."""
    max_attempts = 3
    pool = db_pool
    if pool is None:
        return

    async with pool.acquire() as conn:
        row = await conn.fetchrow(
            """
            SELECT a.*, q.id AS q_id, q.round_type, q.title, q.prompt_md, q.rubric_notes,
                   q.time_limit_sec, q.created_by AS author_id,
                   su.ai_api_base, su.ai_model, su.ai_api_key
            FROM attempts a
            JOIN questions q ON q.id = a.question_id
            JOIN users su ON su.id = a.solved_by
            WHERE a.id = $1::uuid
            """,
            attempt_id,
        )
        if not row:
            return
        already_eval = await conn.fetchval(
            "SELECT 1 FROM evaluations WHERE attempt_id = $1::uuid", attempt_id
        )
        if already_eval:
            await conn.execute(
                "UPDATE attempts SET status = 'evaluated' WHERE id = $1::uuid", attempt_id
            )
            return
        await conn.execute(
            "UPDATE attempts SET status = 'evaluating', eval_last_error = NULL WHERE id = $1::uuid",
            attempt_id,
        )

    image_b64 = row["ui_screenshot_b64"] or row["diagram_png_b64"]
    raw_tr = row["test_results_json"]
    test_results = json.loads(raw_tr) if isinstance(raw_tr, str) else raw_tr

    result: Optional[dict[str, Any]] = None
    last_error = ""
    retries_used = 0

    llm_cfg = resolve_llm_config(dict(row))

    for attempt_num in range(1, max_attempts + 1):
        retries_used = attempt_num
        try:
            result = await evaluate_attempt(
                round_type=row["round_type"],
                title=row["title"],
                prompt_md=row["prompt_md"],
                rubric_notes=row["rubric_notes"] or "",
                code_snapshot=row["code_snapshot"] or "",
                notes_md=row["notes_md"] or "",
                test_results=test_results,
                image_b64=image_b64,
                llm_config=llm_cfg,
            )
            break
        except Exception as exc:
            last_error = str(exc)[:500]
            if attempt_num < max_attempts:
                await asyncio.sleep(2 ** (attempt_num - 1))

    async with pool.acquire() as conn:
        if result is None:
            await conn.execute(
                """
                UPDATE attempts
                SET status = 'evaluation_failed',
                    eval_retry_count = eval_retry_count + $2,
                    eval_last_error = $3
                WHERE id = $1::uuid
                """,
                attempt_id,
                retries_used,
                last_error,
            )
            return

        pass_pct = (
            float(test_results.get("pass_pct"))
            if isinstance(test_results, dict) and test_results.get("total", 0) > 0
            else None
        )
        xp = compute_xp(
            round_type=row["round_type"],
            overall_score=result["overall_score"],
            test_pass_pct=pass_pct,
            duration_sec=row["duration_sec"] or row["time_limit_sec"],
            time_limit_sec=row["time_limit_sec"],
        )

        async with conn.transaction():
            inserted = await conn.fetchval(
                """
                INSERT INTO evaluations (
                    attempt_id, model_name, rubric_scores_json, overall_score, xp_awarded, feedback_md
                )
                VALUES ($1::uuid, $2, $3::jsonb, $4, $5, $6)
                ON CONFLICT (attempt_id) DO NOTHING
                RETURNING id
                """,
                attempt_id,
                result["model_name"],
                json.dumps(result["rubric_scores"]),
                result["overall_score"],
                xp,
                result["feedback_md"],
            )
            if inserted:
                await conn.execute(
                    "UPDATE users SET xp_total = xp_total + $1 WHERE id = $2::uuid",
                    xp,
                    str(row["solved_by"]),
                )
                await _update_user_streak(conn, str(row["solved_by"]))

                # One-time +15 XP author bonus on partner's first completed attempt
                if str(row["author_id"]) != str(row["solved_by"]):
                    bonus_claimed = await conn.fetchval(
                        """
                        UPDATE questions
                        SET author_bonus_awarded = TRUE
                        WHERE id = $1::uuid AND author_bonus_awarded = FALSE
                        RETURNING id
                        """,
                        str(row["q_id"]),
                    )
                    if bonus_claimed:
                        await conn.execute(
                            "UPDATE users SET xp_total = xp_total + 15 WHERE id = $1::uuid",
                            str(row["author_id"]),
                        )

            await conn.execute(
                """
                UPDATE attempts
                SET status = 'evaluated',
                    eval_retry_count = eval_retry_count + $2,
                    eval_last_error = NULL
                WHERE id = $1::uuid
                """,
                attempt_id,
                retries_used,
            )


@app.post("/api/attempts/{attempt_id}/run")
async def run_attempt_tests(
    attempt_id: str,
    req: RunTestsReq,
    user_id: str = Depends(get_current_user_id),
):
    attempt_id = _parse_uuid(attempt_id, "attempt_id")
    async with get_pool().acquire() as conn:
        row = await conn.fetchrow(
            """
            SELECT a.solved_by, a.language, q.room_id, q.round_type, q.test_cases_json
            FROM attempts a
            JOIN questions q ON q.id = a.question_id
            WHERE a.id = $1::uuid
            """,
            attempt_id,
        )
        if not row:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Attempt not found")
        await ensure_room_member(conn, str(row["room_id"]), user_id)
        if row["round_type"] != "dsa":
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "Test runner is only available for DSA rounds")

        raw_tcs = row["test_cases_json"]
        all_tcs = json.loads(raw_tcs) if isinstance(raw_tcs, str) else (raw_tcs or [])
        public_tcs = [tc for tc in all_tcs if not tc.get("is_hidden")]
        lang = req.language or row["language"] or "python"

    return await run_test_cases(req.code_snapshot, lang, public_tcs, include_hidden_io=True)


@app.post("/api/attempts/{attempt_id}/submit")
async def submit_attempt(
    attempt_id: str,
    req: SubmitAttemptReq,
    background_tasks: BackgroundTasks,
    user_id: str = Depends(get_current_user_id),
):
    attempt_id = _parse_uuid(attempt_id, "attempt_id")
    now = _utc_now()

    async with get_pool().acquire() as conn:
        row = await conn.fetchrow(
            """
            SELECT a.solved_by, a.status, a.started_at, a.language,
                   q.room_id, q.time_limit_sec, q.round_type, q.test_cases_json
            FROM attempts a
            JOIN questions q ON q.id = a.question_id
            WHERE a.id = $1::uuid
            """,
            attempt_id,
        )
        if not row:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Attempt not found")
        await ensure_room_member(conn, str(row["room_id"]), user_id)
        if str(row["solved_by"]) != user_id:
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Only the attempt owner can submit")
        if row["status"] != "in_progress":
            raise HTTPException(status.HTTP_409_CONFLICT, "Attempt already submitted")

        lang = req.language or row["language"] or "python"
        test_results = req.test_results_json
        if row["round_type"] == "dsa" and test_results is None:
            raw_tcs = row["test_cases_json"]
            all_tcs = json.loads(raw_tcs) if isinstance(raw_tcs, str) else (raw_tcs or [])
            if all_tcs:
                test_results = await run_test_cases(
                    req.code_snapshot, lang, all_tcs, include_hidden_io=False
                )

        duration_sec = max(0, int((now - row["started_at"]).total_seconds()))
        late_submission = duration_sec > (row["time_limit_sec"] + settings.grace_sec)

        await conn.execute(
            """
            UPDATE attempts
            SET status = 'submitted',
                submitted_at = $2,
                updated_at = $2,
                duration_sec = $3,
                late_submission = $4,
                code_snapshot = $5,
                language = $6,
                notes_md = $7,
                diagram_png_b64 = $8,
                ui_screenshot_b64 = $9,
                test_results_json = $10::jsonb
            WHERE id = $1::uuid
            """,
            attempt_id,
            now,
            duration_sec,
            late_submission,
            req.code_snapshot,
            lang,
            req.notes_md,
            req.diagram_png_b64,
            req.ui_screenshot_b64,
            json.dumps(test_results) if test_results is not None else None,
        )

    background_tasks.add_task(run_ai_evaluation, attempt_id)
    return {
        "attempt_id": attempt_id,
        "status": "submitted",
        "submitted_at": now.isoformat(),
        "duration_sec": duration_sec,
        "late_submission": late_submission,
    }


@app.post("/api/attempts/{attempt_id}/evaluate")
async def retry_evaluation(
    attempt_id: str,
    background_tasks: BackgroundTasks,
    user_id: str = Depends(get_current_user_id),
):
    attempt_id = _parse_uuid(attempt_id, "attempt_id")
    async with get_pool().acquire() as conn:
        row = await conn.fetchrow(
            """
            SELECT a.status, q.room_id
            FROM attempts a
            JOIN questions q ON q.id = a.question_id
            WHERE a.id = $1::uuid
            """,
            attempt_id,
        )
        if not row:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Attempt not found")
        await ensure_room_member(conn, str(row["room_id"]), user_id)
        if row["status"] == "in_progress":
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "Submit the attempt before evaluating")
        if row["status"] == "evaluating":
            return {"attempt_id": attempt_id, "status": "evaluating"}
        await conn.execute(
            "UPDATE attempts SET status = 'submitted', eval_last_error = NULL WHERE id = $1::uuid",
            attempt_id,
        )

    background_tasks.add_task(run_ai_evaluation, attempt_id)
    return {"attempt_id": attempt_id, "status": "submitted"}


@app.get("/api/attempts/{attempt_id}/evaluation")
async def get_evaluation(attempt_id: str, user_id: str = Depends(get_current_user_id)):
    attempt_id = _parse_uuid(attempt_id, "attempt_id")
    async with get_pool().acquire() as conn:
        row = await conn.fetchrow(
            """
            SELECT a.id, a.status, a.duration_sec, a.late_submission,
                   a.eval_retry_count, a.eval_last_error, a.test_results_json,
                   a.diagram_png_b64, a.ui_screenshot_b64, a.code_snapshot, a.notes_md,
                   q.room_id, q.id AS question_id, q.title AS question_title, q.round_type
            FROM attempts a
            JOIN questions q ON q.id = a.question_id
            WHERE a.id = $1::uuid
            """,
            attempt_id,
        )
        if not row:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Attempt not found")
        await ensure_room_member(conn, str(row["room_id"]), user_id)
        ev = await conn.fetchrow(
            "SELECT * FROM evaluations WHERE attempt_id = $1::uuid",
            attempt_id,
        )

    return {
        "attempt_status": row["status"],
        "attempt": row_to_dict(row),
        "evaluation": row_to_dict(ev) if ev else None,
    }


# ---------------------------------------------------------------------------
# Interview Scheduler & LiveKit Video Tunnel (FR-8, FR-9)
# ---------------------------------------------------------------------------


@app.get("/api/interviews")
async def list_my_interviews(user_id: str = Depends(get_current_user_id)):
    async with get_pool().acquire() as conn:
        rows = await conn.fetch(
            """
            SELECT ic.*,
                   r.name AS room_name,
                   q.title AS question_title,
                   q.round_type AS question_round_type,
                   u.name AS creator_name
            FROM interview_calls ic
            JOIN rooms r ON r.id = ic.room_id
            JOIN room_members rm ON rm.room_id = ic.room_id AND rm.user_id = $1::uuid
            JOIN users u ON u.id = ic.created_by
            LEFT JOIN questions q ON q.id = ic.question_id
            ORDER BY ic.scheduled_for ASC
            """,
            user_id,
        )
    return {
        "interviews": [row_to_dict(r) for r in rows],
        "enforce_join_window": settings.livekit_enforce_join_window,
        "early_join_minutes": settings.livekit_early_join_minutes,
        "server_now": _utc_now().isoformat(),
    }


@app.get("/api/rooms/{room_id}/interviews")
async def list_room_interviews(room_id: str, user_id: str = Depends(get_current_user_id)):
    room_id = _parse_uuid(room_id, "room_id")
    async with get_pool().acquire() as conn:
        await ensure_room_member(conn, room_id, user_id)
        rows = await conn.fetch(
            """
            SELECT ic.*,
                   r.name AS room_name,
                   q.title AS question_title,
                   q.round_type AS question_round_type,
                   u.name AS creator_name
            FROM interview_calls ic
            JOIN rooms r ON r.id = ic.room_id
            JOIN users u ON u.id = ic.created_by
            LEFT JOIN questions q ON q.id = ic.question_id
            WHERE ic.room_id = $1::uuid
            ORDER BY ic.scheduled_for ASC
            """,
            room_id,
        )
    return [row_to_dict(r) for r in rows]


@app.post("/api/rooms/{room_id}/interviews", status_code=status.HTTP_201_CREATED)
async def schedule_interview(
    room_id: str,
    req: ScheduleInterviewReq,
    user_id: str = Depends(get_current_user_id),
):
    room_id = _parse_uuid(room_id, "room_id")
    question_id = _parse_uuid(req.question_id, "question_id") if req.question_id else None
    scheduled_for = req.scheduled_for
    if scheduled_for.tzinfo is None:
        scheduled_for = scheduled_for.replace(tzinfo=datetime.timezone.utc)
    lk_room = f"peerprep-{secrets.token_hex(6)}"

    async with get_pool().acquire() as conn:
        await ensure_room_member(conn, room_id, user_id)
        if question_id:
            q_room = await conn.fetchval(
                "SELECT room_id FROM questions WHERE id = $1::uuid", question_id
            )
            if not q_room or str(q_room) != room_id:
                raise HTTPException(status.HTTP_400_BAD_REQUEST, "Linked question not found in this room")
        row = await conn.fetchrow(
            """
            INSERT INTO interview_calls (
                room_id, question_id, created_by, title,
                scheduled_for, duration_min, livekit_room_name
            )
            VALUES ($1::uuid, $2::uuid, $3::uuid, $4, $5, $6, $7)
            RETURNING *
            """,
            room_id,
            question_id,
            user_id,
            req.title.strip(),
            scheduled_for,
            req.duration_min,
            lk_room,
        )
    return row_to_dict(row)


@app.patch("/api/interviews/{interview_id}")
async def update_interview(
    interview_id: str,
    req: UpdateInterviewReq,
    user_id: str = Depends(get_current_user_id),
):
    interview_id = _parse_uuid(interview_id, "interview_id")
    updates = req.model_dump(exclude_unset=True)
    if not updates:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "No fields to update")

    async with get_pool().acquire() as conn:
        existing = await conn.fetchrow(
            "SELECT room_id FROM interview_calls WHERE id = $1::uuid", interview_id
        )
        if not existing:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Interview call not found")
        await ensure_room_member(conn, str(existing["room_id"]), user_id)

        set_parts: list[str] = []
        params: list[Any] = [interview_id]
        for key, value in updates.items():
            if key == "title" and value is not None:
                value = value.strip()
            if key == "scheduled_for" and value is not None and value.tzinfo is None:
                value = value.replace(tzinfo=datetime.timezone.utc)
            if key == "question_id" and value is not None:
                value = _parse_uuid(value, "question_id")
            params.append(value)
            if key == "question_id":
                set_parts.append(f"{key} = ${len(params)}::uuid")
            else:
                set_parts.append(f"{key} = ${len(params)}")

        row = await conn.fetchrow(
            f"UPDATE interview_calls SET {', '.join(set_parts)} WHERE id = $1::uuid RETURNING *",
            *params,
        )
    return row_to_dict(row)


@app.delete("/api/interviews/{interview_id}")
async def cancel_interview(interview_id: str, user_id: str = Depends(get_current_user_id)):
    interview_id = _parse_uuid(interview_id, "interview_id")
    async with get_pool().acquire() as conn:
        existing = await conn.fetchrow(
            "SELECT room_id FROM interview_calls WHERE id = $1::uuid", interview_id
        )
        if not existing:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Interview call not found")
        await ensure_room_member(conn, str(existing["room_id"]), user_id)
        row = await conn.fetchrow(
            "UPDATE interview_calls SET status = 'cancelled' WHERE id = $1::uuid RETURNING *",
            interview_id,
        )
    return row_to_dict(row)


@app.post("/api/interviews/{interview_id}/token")
async def get_livekit_token(interview_id: str, user_id: str = Depends(get_current_user_id)):
    interview_id = _parse_uuid(interview_id, "interview_id")
    now = _utc_now()
    async with get_pool().acquire() as conn:
        call = await conn.fetchrow(
            """
            SELECT ic.*, q.title AS question_title, q.prompt_md AS question_prompt_md,
                   q.round_type AS question_round_type, q.time_limit_sec AS question_time_limit_sec
            FROM interview_calls ic
            LEFT JOIN questions q ON q.id = ic.question_id
            WHERE ic.id = $1::uuid
            """,
            interview_id,
        )
        if not call:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Interview call not found")
        await ensure_room_member(conn, str(call["room_id"]), user_id)
        if call["status"] == "cancelled":
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "This interview call has been cancelled")

        if settings.livekit_enforce_join_window:
            earliest = call["scheduled_for"] - datetime.timedelta(
                minutes=settings.livekit_early_join_minutes
            )
            if now < earliest:
                raise HTTPException(
                    status.HTTP_403_FORBIDDEN,
                    f"Video tunnel opens {settings.livekit_early_join_minutes} minutes before the scheduled start.",
                )

        user_name = await conn.fetchval(
            "SELECT name FROM users WHERE id = $1::uuid", user_id
        ) or "PeerPrep Member"

    token = (
        livekit_api.AccessToken(settings.livekit_api_key, settings.livekit_api_secret)
        .with_identity(user_id)
        .with_name(user_name)
        .with_ttl(datetime.timedelta(hours=2))
        .with_grants(
            livekit_api.VideoGrants(room_join=True, room=call["livekit_room_name"])
        )
        .to_jwt()
    )

    linked_question = None
    if call["question_id"]:
        linked_question = {
            "id": str(call["question_id"]),
            "title": call["question_title"],
            "round_type": call["question_round_type"],
            "prompt_md": call["question_prompt_md"],
            "time_limit_sec": call["question_time_limit_sec"],
        }

    return {
        "token": token,
        "server_url": settings.livekit_url,
        "room_name": call["livekit_room_name"],
        "title": call["title"],
        "duration_min": call["duration_min"],
        "linked_question": linked_question,
    }


@app.get("/api/rooms/{room_id}/history")
async def get_room_history(room_id: str, user_id: str = Depends(get_current_user_id)):
    room_id = _parse_uuid(room_id, "room_id")
    async with get_pool().acquire() as conn:
        await ensure_room_member(conn, room_id, user_id)
        rows = await conn.fetch(
            """
            SELECT a.id, a.question_id, a.solved_by, a.status, a.started_at,
                   a.submitted_at, a.duration_sec, a.late_submission,
                   q.title AS question_title, q.round_type, q.time_limit_sec,
                   u.name AS solver_name,
                   e.overall_score, e.xp_awarded, e.model_name
            FROM attempts a
            JOIN questions q ON q.id = a.question_id
            JOIN users u ON u.id = a.solved_by
            LEFT JOIN evaluations e ON e.attempt_id = a.id
            WHERE q.room_id = $1::uuid
            ORDER BY COALESCE(a.submitted_at, a.started_at) DESC
            LIMIT 100
            """,
            room_id,
        )
    return [row_to_dict(r) for r in rows]
