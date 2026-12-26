"""Shared OpenAI-compatible chat completion helper for PeerPrep.

Supports per-user AI provider overrides (BYOP) with fallback to server .env defaults.
Handles:
- Normalizing api_base (with or without trailing /chat/completions)
- Reasoning models returning message.content=None or exhausting max_tokens
- Extracting the first valid JSON object even if wrapped in fences or prose
- Automatic retries on transient 429/5xx/network errors
- Surfacing HTTP error details cleanly
"""

import asyncio
import json
import re
import time
from dataclasses import dataclass
from typing import Any

import httpx

from app.config import settings

RETRYABLE_STATUS_CODES = {429, 502, 503, 504}


@dataclass(frozen=True)
class LLMConfig:
    api_base: str
    api_key: str
    model: str
    source: str = "server"  # "user" or "server"


def resolve_llm_config(user_row: dict[str, Any] | None = None) -> LLMConfig:
    """Prefers the user's saved provider settings; falls back to server .env."""
    if user_row:
        base = str(user_row.get("ai_api_base") or "").strip()
        key = str(user_row.get("ai_api_key") or "").strip()
        model = str(user_row.get("ai_model") or "").strip()
        if base and key and model:
            return LLMConfig(api_base=base, api_key=key, model=model, source="user")
    return LLMConfig(
        api_base=settings.inkling_api_base.strip(),
        api_key=settings.inkling_api_key.strip(),
        model=settings.inkling_model.strip(),
        source="server",
    )


def resolve_chat_endpoint(api_base: str | None = None) -> str:
    base = (api_base if api_base is not None else settings.inkling_api_base).rstrip("/")
    return base if base.endswith("/chat/completions") else f"{base}/chat/completions"


def mask_api_key(api_key: str) -> str:
    key = (api_key or "").strip()
    if not key:
        return ""
    if len(key) <= 8:
        return "••••"
    return f"{key[:4]}••••{key[-4:]}"


def extract_json_object(text: str) -> dict[str, Any]:
    cleaned = text.strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned, flags=re.IGNORECASE)
        cleaned = re.sub(r"\s*```$", "", cleaned)
        cleaned = cleaned.strip()

    try:
        parsed = json.loads(cleaned)
        if isinstance(parsed, dict):
            return parsed
    except json.JSONDecodeError:
        pass

    start = cleaned.find("{")
    end = cleaned.rfind("}")
    if start != -1 and end > start:
        candidate = cleaned[start : end + 1]
        parsed = json.loads(candidate)
        if isinstance(parsed, dict):
            return parsed

    raise ValueError(f"Model did not return a valid JSON object. Preview: {cleaned[:200]}")


async def test_llm_connection(llm_config: LLMConfig) -> dict[str, Any]:
    """Sends a lightweight ping request to verify endpoint, key, and model."""
    if not llm_config.api_base or not llm_config.api_key or not llm_config.model:
        raise RuntimeError("API base URL, API key, and model are all required.")

    endpoint = resolve_chat_endpoint(llm_config.api_base)
    payload = {
        "model": llm_config.model,
        "messages": [{"role": "user", "content": "Reply with OK."}],
        "max_tokens": 16,
        "temperature": 0,
    }
    started = time.perf_counter()
    async with httpx.AsyncClient(timeout=20.0) as client:
        resp = await client.post(
            endpoint,
            headers={"Authorization": f"Bearer {llm_config.api_key}"},
            json=payload,
        )
    latency_ms = round((time.perf_counter() - started) * 1000)

    if resp.is_error:
        raise RuntimeError(f"HTTP {resp.status_code}: {resp.text[:300]}")

    return {
        "ok": True,
        "model": llm_config.model,
        "endpoint": endpoint,
        "latency_ms": latency_ms,
    }


async def call_json_llm(
    messages: list[dict[str, Any]],
    *,
    llm_config: LLMConfig | None = None,
    max_tokens: int = 2048,
    temperature: float = 0.2,
    timeout: float = 90.0,
    low_reasoning: bool = True,
) -> dict[str, Any]:
    cfg = llm_config or resolve_llm_config()
    if not cfg.api_key:
        raise RuntimeError(
            "No AI API key configured. Add your provider in User Settings or set INKLING_API_KEY in backend/.env."
        )
    if not cfg.api_base or not cfg.model:
        raise RuntimeError("AI API base URL and model must both be configured.")

    endpoint = resolve_chat_endpoint(cfg.api_base)
    payload: dict[str, Any] = {
        "model": cfg.model,
        "messages": messages,
        "max_tokens": max_tokens,
        "temperature": temperature,
    }
    if low_reasoning:
        payload["reasoning_effort"] = "low"

    resp: httpx.Response | None = None
    last_exc: Exception | None = None
    async with httpx.AsyncClient(timeout=timeout) as client:
        for attempt in range(1, 4):
            try:
                resp = await client.post(
                    endpoint,
                    headers={"Authorization": f"Bearer {cfg.api_key}"},
                    json=payload,
                )
                # If a provider doesn't support reasoning_effort, retry once without it
                if (
                    resp.status_code == 400
                    and "reasoning_effort" in payload
                    and "reasoning" in resp.text.lower()
                ):
                    payload.pop("reasoning_effort", None)
                    continue
                if resp.status_code not in RETRYABLE_STATUS_CODES or attempt == 3:
                    break
            except httpx.TransportError as exc:
                last_exc = exc
                if attempt == 3:
                    raise RuntimeError(f"LLM network error: {exc}") from exc
            await asyncio.sleep(1.0 * attempt)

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
            f"model={cfg.model}). If the model spent all tokens thinking, "
            "try increasing max_tokens or using a simpler prompt."
        )

    return extract_json_object(str(raw_content))
