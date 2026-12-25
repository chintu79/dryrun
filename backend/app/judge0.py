"""Judge0 CE execution adapter with safe non-executing mock fallback.

Never executes untrusted user code on the API server.
"""

from typing import Any

import httpx

from app.config import settings

# Standard Judge0 CE language IDs
JUDGE0_LANGUAGE_IDS: dict[str, int] = {
    "python": 71,      # Python (3.8.1)
    "javascript": 63,  # JavaScript (Node.js 12.14.0)
    "typescript": 74,  # TypeScript (3.7.4)
    "cpp": 54,         # C++ (GCC 9.2.0)
    "java": 62,        # Java (OpenJDK 13.0.1)
}


def _normalize(text: str | None) -> str:
    if text is None:
        return ""
    return "\n".join(line.rstrip() for line in text.strip().splitlines())


async def _run_single_judge0(
    client: httpx.AsyncClient,
    source_code: str,
    language_id: int,
    stdin: str,
    expected_output: str,
) -> dict[str, Any]:
    url = f"{settings.judge0_url.rstrip('/')}/submissions?base64_encoded=false&wait=true"
    payload = {
        "source_code": source_code,
        "language_id": language_id,
        "stdin": stdin,
        "expected_output": expected_output,
        "cpu_time_limit": 2.0,
        "memory_limit": 262144,  # 256 MB
    }
    resp = await client.post(url, json=payload)
    resp.raise_for_status()
    data = resp.json()

    status_info = data.get("status") or {}
    status_id = status_info.get("id", 0)
    status_desc = status_info.get("description", "Unknown")
    stdout = data.get("stdout") or ""
    stderr = data.get("stderr") or data.get("compile_output") or ""
    passed = status_id == 3 or (
        status_id == 0 and _normalize(stdout) == _normalize(expected_output)
    )
    return {
        "passed": passed,
        "status": status_desc,
        "stdout": stdout.strip(),
        "stderr": stderr.strip(),
        "time_ms": round(float(data.get("time") or 0) * 1000, 1),
        "memory_kb": data.get("memory"),
    }


def _mock_results(test_cases: list[dict[str, Any]], include_hidden_io: bool) -> dict[str, Any]:
    """Safe non-executing fallback when Judge0 is unavailable in local dev."""
    cases = []
    for idx, tc in enumerate(test_cases):
        is_hidden = bool(tc.get("is_hidden", False))
        cases.append(
            {
                "index": idx + 1,
                "is_hidden": is_hidden,
                "passed": False,
                "status": "Mocked (Judge0 unavailable)",
                "input": None if (is_hidden and not include_hidden_io) else tc.get("input", ""),
                "expected_output": (
                    None if (is_hidden and not include_hidden_io) else tc.get("expected_output", "")
                ),
                "stdout": "",
                "stderr": "Start Judge0 with: docker compose --profile judge0 up -d",
                "time_ms": 0.0,
            }
        )
    return {
        "mode": "mock",
        "total": len(cases),
        "passed_count": 0,
        "pass_pct": 0.0,
        "cases": cases,
        "note": "Judge0 sandbox is offline; tests were not executed on the API server.",
    }


async def run_test_cases(
    source_code: str,
    language: str,
    test_cases: list[dict[str, Any]],
    include_hidden_io: bool = False,
) -> dict[str, Any]:
    if not test_cases:
        return {
            "mode": "empty",
            "total": 0,
            "passed_count": 0,
            "pass_pct": 0.0,
            "cases": [],
        }

    lang_id = JUDGE0_LANGUAGE_IDS.get(language)
    if not lang_id:
        raise ValueError(f"Unsupported Judge0 language: {language}")

    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            cases = []
            passed_count = 0
            for idx, tc in enumerate(test_cases):
                is_hidden = bool(tc.get("is_hidden", False))
                stdin = str(tc.get("input", ""))
                expected = str(tc.get("expected_output", ""))
                res = await _run_single_judge0(client, source_code, lang_id, stdin, expected)
                if res["passed"]:
                    passed_count += 1
                cases.append(
                    {
                        "index": idx + 1,
                        "is_hidden": is_hidden,
                        "passed": res["passed"],
                        "status": res["status"],
                        "input": None if (is_hidden and not include_hidden_io) else stdin,
                        "expected_output": (
                            None if (is_hidden and not include_hidden_io) else expected
                        ),
                        "stdout": None if (is_hidden and not include_hidden_io) else res["stdout"],
                        "stderr": res["stderr"],
                        "time_ms": res["time_ms"],
                    }
                )
        total = len(cases)
        return {
            "mode": "judge0",
            "total": total,
            "passed_count": passed_count,
            "pass_pct": round(passed_count / total, 4) if total else 0.0,
            "cases": cases,
        }
    except Exception:
        if settings.judge0_fallback_mock:
            return _mock_results(test_cases, include_hidden_io)
        raise
