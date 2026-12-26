"""AI authoring assistant for PeerPrep Question Builder.

Improvements:
- Strictly generates BOILERPLATE starter code (signatures + I/O parsing + TODO only — NEVER the solution).
- Runs `target == "all"` as small focused parallel requests so reasoning models stay fast
  and never hit max_tokens exhaustion.
- Uses low_reasoning=True (with automatic fallback if a provider rejects reasoning_effort).
"""

import asyncio
import json
from typing import Any, Literal, Optional

from app.llm import LLMConfig, call_json_llm, resolve_llm_config

AssistTarget = Literal["description", "starter_code", "test_cases", "all"]

NO_SOLUTION_RULE = (
    "CRITICAL: Generate ONLY an empty starter boilerplate skeleton (function/class signature, "
    "minimal stdin/stdout parsing or bare React component shell, and a `# TODO` / `// TODO` comment). "
    "DO NOT write the algorithm, logic, loops, hash maps, DP, or working solution. "
    "A candidate must solve the problem themselves."
)


async def _generate_single(
    target: Literal["description", "starter_code", "test_cases", "rubric_notes"],
    round_type: str,
    title: str,
    language: str,
    prompt_md: str,
    starter_code: str,
    test_cases: list[dict[str, Any]] | None,
    instructions: str,
    cfg: LLMConfig,
) -> dict[str, Any]:
    if target == "description":
        schema = "prompt_md (string: concise Markdown problem statement with constraints and 1-2 examples; no solution)"
        extra_rules = "Be concise and clear."
        max_tokens = 1800
    elif target == "starter_code":
        if round_type == "machine_coding":
            schema = "starter_code (string: minimal React TSX component shell with TODO comments only)"
        else:
            schema = f"starter_code (string: minimal {language} boilerplate skeleton with stdin/stdout parsing and TODO comment only)"
        java_rule = " For Java, the public class MUST be named `Main` (Judge0 compiles Main.java)." if language == "java" else ""
        extra_rules = NO_SOLUTION_RULE + java_rule
        max_tokens = 1200
    elif target == "test_cases":
        schema = (
            "test_cases_json (array of 4 objects: "
            "{input: string, expected_output: string, is_hidden: boolean}; "
            "2 public + 2 hidden edge cases; exact stdin/stdout strings)"
        )
        extra_rules = "Keep inputs short and exact."
        max_tokens = 1600
    else:
        schema = "rubric_notes (string: 2-3 concise bullet grading hints for an AI evaluator)"
        extra_rules = "Be very concise."
        max_tokens = 800

    system_prompt = (
        "You are a fast, concise technical interview author. "
        f"Return ONLY valid JSON with key(s): {schema}. "
        f"{extra_rules} "
        "Do not think at length. Output ONLY the raw JSON object."
    )

    user_prompt = (
        f"Round: {round_type}\n"
        f"Title: {title or 'Untitled'}\n"
        f"Language: {language}\n"
        f"Instructions: {instructions or 'None'}\n"
    )
    if target == "description" and prompt_md.strip():
        user_prompt += f"Existing Prompt (enhance):\n{prompt_md[:2500]}\n"
    if target == "starter_code":
        if prompt_md.strip():
            user_prompt += f"Prompt Context:\n{prompt_md[:1500]}\n"
        if starter_code.strip():
            user_prompt += f"Existing Starter Code (strip any solution, keep skeleton only):\n{starter_code[:2000]}\n"
    if target == "test_cases":
        if prompt_md.strip():
            user_prompt += f"Prompt Context:\n{prompt_md[:2000]}\n"
        if test_cases:
            user_prompt += f"Existing Test Cases:\n{json.dumps(test_cases)[:1500]}\n"
    if target == "rubric_notes" and prompt_md.strip():
        user_prompt += f"Prompt Context:\n{prompt_md[:1500]}\n"

    return await call_json_llm(
        messages=[
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_prompt},
        ],
        llm_config=cfg,
        max_tokens=max_tokens,
        temperature=0.2,
        timeout=90.0,
        low_reasoning=True,
    )


def _normalize_result(parsed: dict[str, Any]) -> dict[str, Any]:
    out: dict[str, Any] = {}
    for key in ("prompt_md", "starter_code", "rubric_notes"):
        if key in parsed and isinstance(parsed[key], str):
            out[key] = parsed[key]
    if "test_cases_json" in parsed and isinstance(parsed["test_cases_json"], list):
        out["test_cases_json"] = [
            {
                "input": str(tc.get("input", "")),
                "expected_output": str(tc.get("expected_output", "")),
                "is_hidden": bool(tc.get("is_hidden", False)),
            }
            for tc in parsed["test_cases_json"]
            if isinstance(tc, dict)
        ]
    return out


async def generate_question_content(
    target: AssistTarget,
    round_type: str,
    title: str,
    language: str,
    prompt_md: str = "",
    starter_code: str = "",
    test_cases: list[dict[str, Any]] | None = None,
    instructions: str = "",
    llm_config: Optional[LLMConfig] = None,
) -> dict[str, Any]:
    cfg = llm_config or resolve_llm_config()

    if target != "all":
        parsed = await _generate_single(
            target, round_type, title, language, prompt_md, starter_code, test_cases, instructions, cfg
        )
        return {"model_name": cfg.model, **_normalize_result(parsed)}

    # For "all": generate description first if empty so starter/tests match the exact I/O format,
    # then fan out starter_code, test_cases, and rubric_notes in parallel!
    result: dict[str, Any] = {"model_name": cfg.model}
    effective_prompt = prompt_md

    desc_parsed = await _generate_single(
        "description", round_type, title, language, prompt_md, starter_code, test_cases, instructions, cfg
    )
    desc_norm = _normalize_result(desc_parsed)
    result.update(desc_norm)
    if desc_norm.get("prompt_md"):
        effective_prompt = desc_norm["prompt_md"]

    tasks: list[tuple[str, Any]] = [
        (
            "rubric_notes",
            _generate_single(
                "rubric_notes", round_type, title, language, effective_prompt, starter_code, test_cases, instructions, cfg
            ),
        )
    ]
    if round_type in ("dsa", "machine_coding"):
        tasks.append(
            (
                "starter_code",
                _generate_single(
                    "starter_code", round_type, title, language, effective_prompt, starter_code, test_cases, instructions, cfg
                ),
            )
        )
    if round_type == "dsa":
        tasks.append(
            (
                "test_cases",
                _generate_single(
                    "test_cases", round_type, title, language, effective_prompt, starter_code, test_cases, instructions, cfg
                ),
            )
        )

    responses = await asyncio.gather(*(coro for _, coro in tasks), return_exceptions=True)
    for _name, resp in zip((n for n, _ in tasks), responses):
        if isinstance(resp, dict):
            result.update(_normalize_result(resp))

    return result
