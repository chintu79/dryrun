"""Idempotent seed script for PeerPrep local development.

Creates:
- 2 demo users:
    alex@peerprep.dev / password123
    maya@peerprep.dev / password123
- 1 shared 2-person room ("Demo Prep Room", invite code: DEMO2026)
- 4 sample questions (one for each round type: dsa, machine_coding, system_design, behavioral)
"""

import asyncio
import json

import asyncpg

from app.auth import hash_password
from app.config import settings

DEMO_USERS = [
    ("Alex Rivera", "alex@peerprep.dev", "password123"),
    ("Maya Chen", "maya@peerprep.dev", "password123"),
]

DEMO_ROOM_NAME = "Demo Prep Room"
DEMO_INVITE_CODE = "DEMO2026"

SAMPLE_QUESTIONS = [
    {
        "author_email": "alex@peerprep.dev",
        "round_type": "dsa",
        "title": "Two Sum Indices",
        "prompt_md": (
            "Given an integer array `nums` on the first line (space-separated) and an integer `target` "
            "on the second line, print the two **0-based indices** (space-separated, smaller index first) "
            "such that they add up to `target`.\n\n"
            "### Constraints\n"
            "- Exactly one valid solution exists.\n"
            "- You may not use the same element twice.\n"
            "- Aim for **O(n)** time complexity.\n\n"
            "### Example\n"
            "```\nInput:\n2 7 11 15\n9\n\nOutput:\n0 1\n```"
        ),
        "starter_code": (
            "import sys\n\n"
            "def solve():\n"
            "    data = sys.stdin.read().strip().splitlines()\n"
            "    nums = list(map(int, data[0].split()))\n"
            "    target = int(data[1])\n"
            "    # TODO: print the two indices separated by a space\n\n"
            "if __name__ == '__main__':\n"
            "    solve()\n"
        ),
        "language": "python",
        "test_cases_json": [
            {"input": "2 7 11 15\n9\n", "expected_output": "0 1", "is_hidden": False},
            {"input": "3 2 4\n6\n", "expected_output": "1 2", "is_hidden": False},
            {"input": "3 3\n6\n", "expected_output": "0 1", "is_hidden": True},
        ],
        "rubric_notes": "Prefer hash map O(n) solution over O(n^2) nested loops. Check edge cases with duplicates.",
        "time_limit_sec": 1800,
    },
    {
        "author_email": "maya@peerprep.dev",
        "round_type": "machine_coding",
        "title": "Build a Debounced Search Box",
        "prompt_md": (
            "Create a React search component that:\n"
            "1. Debounces user input by **300ms** before firing a search.\n"
            "2. Cancels or ignores stale out-of-order responses.\n"
            "3. Supports keyboard navigation (`ArrowDown`, `ArrowUp`, `Enter`, `Escape`).\n"
            "4. Handles loading, empty, and error states cleanly.\n\n"
            "### Bonus\n"
            "- Highlight matching substring inside each result row.\n"
            "- Add accessible ARIA roles for combobox/listbox."
        ),
        "starter_code": (
            "import { useState } from 'react';\n\n"
            "export default function SearchBox() {\n"
            "  const [query, setQuery] = useState('');\n"
            "  return (\n"
            "    <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder=\"Search...\" />\n"
            "  );\n"
            "}\n"
        ),
        "language": "typescript",
        "test_cases_json": [],
        "rubric_notes": "Evaluate debounce correctness, race-condition handling, keyboard accessibility, and modularity.",
        "time_limit_sec": 2700,
    },
    {
        "author_email": "alex@peerprep.dev",
        "round_type": "system_design",
        "title": "Design a Rate Limiter Service",
        "prompt_md": (
            "Design a distributed rate limiter protecting a multi-tenant public API gateway.\n\n"
            "### Functional Requirements\n"
            "- Per-API-key and per-IP rate limits (e.g., 100 req/min, 1000 req/hr).\n"
            "- Return `429 Too Many Requests` with `Retry-After` headers.\n"
            "- Low added latency (**< 5ms p99**).\n\n"
            "### Non-Functional Requirements\n"
            "- High availability (fail-open vs fail-closed trade-off).\n"
            "- Discuss sliding window vs token bucket and Redis cluster scaling."
        ),
        "starter_code": "",
        "language": "python",
        "test_cases_json": [],
        "rubric_notes": "Look for algorithm trade-offs, atomic Redis Lua scripts, multi-region behavior, and failure handling.",
        "time_limit_sec": 2700,
    },
    {
        "author_email": "maya@peerprep.dev",
        "round_type": "behavioral",
        "title": "Resolving a Production Incident Under Pressure",
        "prompt_md": (
            "Tell me about a time a critical system broke in production and you were involved in resolving it.\n\n"
            "Use the **STAR** structure:\n"
            "- **Situation:** What was the system, impact, and urgency?\n"
            "- **Task:** What was your specific responsibility?\n"
            "- **Action:** How did you triage, communicate, and mitigate?\n"
            "- **Result:** What was the outcome and what did you change afterward to prevent recurrence?"
        ),
        "starter_code": "",
        "language": "python",
        "test_cases_json": [],
        "rubric_notes": "Evaluate clarity, ownership, blameless post-mortem mindset, and measurable follow-up actions.",
        "time_limit_sec": 900,
    },
]


async def seed() -> None:
    conn = await asyncpg.connect(settings.database_url)
    try:
        user_ids: dict[str, str] = {}
        for name, email, password in DEMO_USERS:
            existing = await conn.fetchval("SELECT id FROM users WHERE email = $1", email)
            if existing:
                user_ids[email] = str(existing)
            else:
                uid = await conn.fetchval(
                    "INSERT INTO users (name, email, password_hash) VALUES ($1, $2, $3) RETURNING id",
                    name,
                    email,
                    hash_password(password),
                )
                user_ids[email] = str(uid)

        room_id = await conn.fetchval(
            "SELECT id FROM rooms WHERE invite_code = $1", DEMO_INVITE_CODE
        )
        if not room_id:
            room_id = await conn.fetchval(
                "INSERT INTO rooms (name, invite_code) VALUES ($1, $2) RETURNING id",
                DEMO_ROOM_NAME,
                DEMO_INVITE_CODE,
            )

        for uid in user_ids.values():
            await conn.execute(
                "INSERT INTO room_members (room_id, user_id) VALUES ($1, $2::uuid) ON CONFLICT DO NOTHING",
                room_id,
                uid,
            )

        inserted_q = 0
        for q in SAMPLE_QUESTIONS:
            exists = await conn.fetchval(
                "SELECT 1 FROM questions WHERE room_id = $1 AND title = $2",
                room_id,
                q["title"],
            )
            if not exists:
                await conn.execute(
                    """
                    INSERT INTO questions (
                        room_id, created_by, round_type, title, prompt_md,
                        starter_code, language, test_cases_json, rubric_notes, time_limit_sec
                    )
                    VALUES ($1, $2::uuid, $3, $4, $5, $6, $7, $8::jsonb, $9, $10)
                    """,
                    room_id,
                    user_ids[q["author_email"]],
                    q["round_type"],
                    q["title"],
                    q["prompt_md"],
                    q["starter_code"],
                    q["language"],
                    json.dumps(q["test_cases_json"]),
                    q["rubric_notes"],
                    q["time_limit_sec"],
                )
                inserted_q += 1

        print(f"Seed complete. Room: {DEMO_ROOM_NAME} ({DEMO_INVITE_CODE}), new questions added: {inserted_q}")
        print("Demo accounts:")
        for name, email, password in DEMO_USERS:
            print(f"  - {name}: {email} / {password}")
    finally:
        await conn.close()


if __name__ == "__main__":
    asyncio.run(seed())
