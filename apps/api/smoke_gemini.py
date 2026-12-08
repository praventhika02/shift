"""Run two synthetic Gemini generation calls and check configured model metadata."""

import asyncio
import json
from uuid import uuid4

from pydantic import BaseModel

from app.core.config import Settings
from app.core.errors import ApiError
from app.schemas.workflow import JobExtraction, Segment
from app.services.ai import AI
from app.services.ai_providers import configured_models, configured_provider
from app.services.evidence import verify_references


class EvidenceVerdict(BaseModel):
    supported: bool


async def main() -> None:
    config = Settings(ai_retries=0)
    provider = configured_provider(config)
    if config.ai_provider != "gemini" or not provider:
        raise SystemExit(
            "Select Gemini and configure the server key."
        )
    if not await asyncio.wait_for(provider.available(set(configured_models(config))), timeout=10):
        raise SystemExit("A configured Gemini model does not support generateContent.")
    source = Segment(
        id="job-1",
        location="Synthetic posting",
        text="Museum interns catalogue donated photographs and record their origins.",
    )
    ai = AI(config, str(uuid4()))
    result = await ai.parse(
        "smoke_analysis",
        "Extract the single stated responsibility from this synthetic posting. "
        "Quote the source exactly. Use null for absent facts and empty lists for absent skills.",
        {"sources": [source.model_dump()]},
        JobExtraction,
    )
    verify_references(result.model_dump(), [source])
    verdict = await ai.parse(
        "smoke_verification",
        "Check whether the source explicitly supports the claimed duty.",
        {"source": source.text, "claim": result.responsibilities[0].responsibility.text},
        EvidenceVerdict,
        verifier=True,
    )
    if not verdict.supported:
        raise SystemExit("Gemini verifier did not confirm the synthetic claim.")
    print(json.dumps({"verified": True, "calls": ai.events}))


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except ApiError as exc:
        raise SystemExit(f"Gemini smoke failed: {exc.code} (HTTP {exc.status}).") from None
    except Exception as exc:
        raise SystemExit(f"Gemini smoke failed: {type(exc).__name__}.") from None
