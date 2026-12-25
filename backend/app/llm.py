"""Shared OpenAI-compatible chat completion helper for PeerPrep.

Handles:
- Normalizing INKLING_API_BASE (with or without trailing /chat/completions)
- Reasoning models returning message.content=None or exhausting max_tokens
- Extracting the first valid JSON object even if wrapped in fences or prose
- Surfacing HTTP error details cleanly
"""

import asyncio
import json
import re
from typing import Any

import httpx

from app.config import settings

RETRYABLE_STATUS_CODES = {429, 502, 503, 504}


def resolve_chat_endpoint() -> str:
    base = settings.inkling_api_base.rstrip("/")
    return base if base.endswith("/chat/completions") else f"{base}/chat/completions"


def extract_json_object(text: str) -> dict[str, Any]:
    cleaned = text.strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned, flags=re.IGNORECASE)
        cleaned = re.sub(r"\s*```$", "", cleaned)
        cleaned = cleaned.strip()

    # Direct parse first
    try:
        parsed = json.loads(cleaned)
        if isinstance(parsed, dict):
            return parsed
    except json.JSONDecodeError:
        pass

    # Fallback: locate outermost JSON object in surrounding prose
    start = cleaned.find("{")
    end = cleaned.rfind("}")
    if start != -1 and end > start:
        candidate = cleaned[start : end + 1]
        parsed = json.loads(candidate)
        if isinstance(parsed, dict):
            return parsed

    raise ValueError(f"Model did not return a valid JSON object. Preview: {cleaned[:200]}")


async def call_json_llm(
    messages: list[dict[str, Any]],
    *,
    max_tokens: int = 2048,
    temperature: float = 0.2,
    timeout: float = 60.0,
) -> dict[str, Any]:
    if not settings.inkling_api_key.strip():
        raise RuntimeError("INKLING_API_KEY is not configured in backend/.env")

    endpoint = resolve_chat_endpoint()
    payload: dict[str, Any] = {
        "model": settings.inkling_model,
        "messages": messages,
        "max_tokens": max_tokens,
        "temperature": temperature,
    }

    resp: httpx.Response | None = None
    last_exc: Exception | None = None
    async with httpx.AsyncClient(timeout=timeout) as client:
        for attempt in range(1, 4):
            try:
                resp = await client.post(
                    endpoint,
                    headers={"Authorization": f"Bearer {settings.inkling_api_key}"},
                    json=payload,
                )
                if resp.status_code not in RETRYABLE_STATUS_CODES or attempt == 3:
                    break
            except httpx.TransportError as exc:
                last_exc = exc
                if attempt == 3:
                    raise RuntimeError(f"LLM network error: {exc}") from exc
            await asyncio.sleep(1.5 * attempt)

    if resp is None:
        raise RuntimeError(f"LLM request failed: {last_exc}")

    if resp.is_error:
        detail = resp.text[:400]
        raise RuntimeError(f"LLM HTTP {resp.status_code}: {detail}")

    data = resp.json()
    choices = data.get("choices") or []
    if not choices:
        raise RuntimeError(f"LLM returned no choices: {json.dumps(data)[:300]}")

    choice = choices[0]
    message = choice.get("message") or {}
    finish_reason = choice.get("finish_reason")

    raw_content = message.get("content")
    if isinstance(raw_content, list):
        # Some providers return content blocks instead of a plain string
        raw_content = "".join(
            str(part.get("text", ""))
            for part in raw_content
            if isinstance(part, dict)
        )

    if not raw_content or not str(raw_content).strip():
        reasoning = message.get("reasoning_content")
        if isinstance(reasoning, str) and "{" in reasoning and "}" in reasoning:
            try:
                return extract_json_object(reasoning)
            except Exception:
                pass
        raise RuntimeError(
            f"LLM returned empty content (finish_reason={finish_reason!r}, "
            f"model={settings.inkling_model}). If the model spent all tokens thinking, "
            "try increasing max_tokens or using a simpler prompt."
        )

    return extract_json_object(str(raw_content))
