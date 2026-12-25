"""AI authoring assistant for PeerPrep Question Builder.

Uses the configured OpenAI-compatible model endpoint to write or enhance:
- prompt_md (Markdown problem description)
- starter_code (language-specific starter template)
- test_cases_json (DSA stdin/stdout test cases with is_hidden)
- rubric_notes (optional grading hints)
"""

import json
from typing import Any, Literal

from app.config import settings
from app.llm import call_json_llm

AssistTarget = Literal["description", "starter_code", "test_cases", "all"]


async def generate_question_content(
    target: AssistTarget,
    round_type: str,
    title: str,
    language: str,
    prompt_md: str = "",
    starter_code: str = "",
    test_cases: list[dict[str, Any]] | None = None,
    instructions: str = "",
) -> dict[str, Any]:
    fields_map = {
        "description": "prompt_md (string, clean Markdown problem statement with constraints & examples)",
        "starter_code": f"starter_code (string, clean runnable starter template in {language})",
        "test_cases": (
            "test_cases_json (array of 4-6 objects: "
            "{input: string, expected_output: string, is_hidden: boolean}; "
            "make 2 public and the rest hidden edge cases; exact stdin/stdout strings)"
        ),
        "all": (
            "prompt_md (string, Markdown), "
            f"starter_code (string, {language} template if dsa/machine_coding else empty string), "
            "test_cases_json (array of {input, expected_output, is_hidden} if dsa else []), "
            "rubric_notes (string, concise grading hints for an AI interviewer)"
        ),
    }

    system_prompt = (
        "You are an expert technical interview author. "
        "Return ONLY a valid JSON object containing the requested key(s): "
        f"{fields_map[target]}. "
        "If existing content is provided, enhance and polish it while preserving intent. "
        "Keep reasoning minimal and output no text outside the JSON object."
    )

    user_prompt = (
        f"Target: {target}\n"
        f"Round Type: {round_type}\n"
        f"Title: {title or 'Untitled'}\n"
        f"Language: {language}\n"
        f"Author Instructions: {instructions or 'None'}\n\n"
        f"Existing Prompt:\n{prompt_md[:3000]}\n\n"
        f"Existing Starter Code:\n{starter_code[:3000]}\n\n"
        f"Existing Test Cases:\n{json.dumps(test_cases or [])[:2000]}"
    )

    parsed = await call_json_llm(
        messages=[
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_prompt},
        ],
        max_tokens=3072,
        temperature=0.3,
        timeout=60.0,
    )

    result: dict[str, Any] = {
        "model_name": settings.inkling_model,
    }
    for key in ("prompt_md", "starter_code", "rubric_notes"):
        if key in parsed and isinstance(parsed[key], str):
            result[key] = parsed[key]
    if "test_cases_json" in parsed and isinstance(parsed["test_cases_json"], list):
        result["test_cases_json"] = [
            {
                "input": str(tc.get("input", "")),
                "expected_output": str(tc.get("expected_output", "")),
                "is_hidden": bool(tc.get("is_hidden", False)),
            }
            for tc in parsed["test_cases_json"]
            if isinstance(tc, dict)
        ]
    return result
