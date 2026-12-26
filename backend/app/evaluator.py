"""AI rubric evaluator using the configured OpenAI-compatible model endpoint.

Includes:
- Tight JSON rubric prompt + generous max_tokens headroom for reasoning models
- Multimodal image_url support (for System Design / Machine Coding PNGs)
- XP reward computation matching the PRD formula
"""

import json
from typing import Any, Optional

from app.llm import LLMConfig, call_json_llm, resolve_llm_config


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
        xp = (test_pass_pct * 50.0) + ((overall_score / 100.0) * 30.0) + (time_bonus * 20.0)
        return max(0, min(100, round(xp)))
    return max(0, min(100, int(overall_score)))


async def evaluate_attempt(
    round_type: str,
    title: str,
    prompt_md: str,
    rubric_notes: str,
    code_snapshot: str,
    notes_md: str,
    test_results: Optional[dict[str, Any]] = None,
    image_b64: Optional[str] = None,
    llm_config: Optional[LLMConfig] = None,
) -> dict[str, Any]:
    """Calls the configured AI model with a tight JSON rubric schema."""
    cfg = llm_config or resolve_llm_config()
    system_prompt = (
        "You are a concise technical interview evaluator. "
        "Return ONLY valid JSON with keys: "
        "overall_score (int 0-100), "
        "rubric_scores (object with 3-4 short keys mapped to int 0-100), "
        "feedback_md (short Markdown with Strengths, Improvements, Next Step). "
        "Keep reasoning brief and output no text outside the JSON object."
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

    parsed = await call_json_llm(
        messages=[
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": content},
        ],
        llm_config=cfg,
        max_tokens=2048,
        temperature=0.2,
        timeout=90.0,
        low_reasoning=True,
    )

    rubric_raw = parsed.get("rubric_scores") or {}
    rubric_scores = (
        {
            str(k): max(0, min(100, int(v)))
            for k, v in rubric_raw.items()
            if isinstance(v, (int, float))
        }
        if isinstance(rubric_raw, dict)
        else {}
    )
    return {
        "model_name": cfg.model,
        "overall_score": max(0, min(100, int(parsed.get("overall_score", 0)))),
        "rubric_scores": rubric_scores,
        "feedback_md": str(parsed.get("feedback_md", "")),
    }
