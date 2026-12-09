from dataclasses import dataclass
from typing import Protocol

import httpx
from google import genai
from google.genai import errors, types
from openai import APIConnectionError, APIStatusError, AsyncOpenAI, OpenAIError
from pydantic import BaseModel

from app.core.config import Settings


@dataclass
class ModelResponse:
    data: BaseModel | str | None
    model: str | None
    input_tokens: int | None = None
    output_tokens: int | None = None
    finish_reason: str | None = None


class ProviderFailure(Exception):
    def __init__(self, code: str, status: int, retry_after: float | None = None):
        self.code = code
        self.status = status
        self.retry_after = retry_after
        self.upstream_status: int | None = None


class Provider(Protocol):
    async def generate(
        self,
        model: str,
        instructions: str,
        data: str,
        schema: type[BaseModel],
    ) -> ModelResponse: ...

    async def available(self, models: set[str]) -> bool: ...


class OpenAIProvider:
    def __init__(self, key: str, settings: Settings):
        self.key = key
        self.settings = settings

    async def generate(
        self,
        model: str,
        instructions: str,
        data: str,
        schema: type[BaseModel],
    ) -> ModelResponse:
        try:
            async with AsyncOpenAI(
                api_key=self.key,
                timeout=self.settings.ai_timeout_seconds,
                max_retries=0,
            ) as client:
                response = await client.responses.parse(
                    model=model,
                    instructions=instructions,
                    input=data,
                    text_format=schema,
                    max_output_tokens=self.settings.ai_max_output_tokens,
                    store=False,
                )
        except APIStatusError as exc:
            if exc.status_code == 429 and exc.code == "insufficient_quota":
                raise ProviderFailure("ai_quota_exhausted", 429) from None
            raise status_failure(exc.status_code, 0.5) from None
        except APIConnectionError as exc:
            if isinstance(exc.__cause__, httpx.TimeoutException):
                raise ProviderFailure("ai_timeout", 504) from None
            raise ProviderFailure("ai_unavailable", 503) from None
        except OpenAIError:
            raise ValueError("Invalid structured response") from None
        usage = response.usage
        return ModelResponse(
            response.output_parsed if response.status == "completed" else None,
            response.model,
            usage.input_tokens if usage else None,
            usage.output_tokens if usage else None,
        )

    async def available(self, models: set[str]) -> bool:
        async with AsyncOpenAI(api_key=self.key, timeout=4, max_retries=0) as client:
            for model in sorted(models):
                await client.models.retrieve(model)
        return True


def status_failure(status: int, retry_after: float | None = None) -> ProviderFailure:
    if status == 429:
        return ProviderFailure("ai_rate_limit", 429, retry_after)
    if status == 404:
        return ProviderFailure("ai_model_unavailable", 503)
    if status in {408, 504}:
        return ProviderFailure("ai_timeout", 504)
    return ProviderFailure("ai_unavailable", 503, 0.5 if status == 503 else None)


def gemini_failure(exc: errors.APIError) -> ProviderFailure:
    if exc.code != 429:
        failure = status_failure(exc.code)
        failure.upstream_status = exc.code
        if exc.code == 400 and "schema" in (exc.message or "").lower():
            failure.code = "ai_schema_rejected"
        return failure
    body = exc.details
    details = body.get("error", body).get("details", []) if isinstance(body, dict) else []
    delay = None
    for detail in details:
        if detail.get("@type", "").endswith("QuotaFailure"):
            for violation in detail.get("violations", []):
                labels = f"{violation.get('quotaId', '')} {violation.get('quotaMetric', '')}"
                if any(value in labels.lower() for value in ("perday", "per_day", "daily")):
                    return ProviderFailure("ai_quota_exhausted", 429)
                if violation.get("quotaValue") in (0, "0"):
                    return ProviderFailure("ai_quota_exhausted", 429)
        if detail.get("@type", "").endswith("RetryInfo"):
            seconds = detail.get("retryDelay", "")
            if isinstance(seconds, str) and seconds.endswith("s"):
                try:
                    delay = max(0.5, float(seconds[:-1]))
                except ValueError:
                    pass
    return status_failure(429, delay if delay is not None and delay <= 5 else None)


def gemini_schema(schema: dict) -> dict:
    # Gemini rejects highly constrained schemas. Pydantic still applies every local constraint.
    result = {
        key: value
        for key, value in schema.items()
        if key not in {"title", "minLength", "maxLength", "minItems", "maxItems", "format"}
    }
    for key in ("properties", "$defs"):
        if key in result:
            result[key] = {name: gemini_schema(value) for name, value in result[key].items()}
    if "items" in result:
        result["items"] = gemini_schema(result["items"])
    if "anyOf" in result:
        result["anyOf"] = [gemini_schema(item) for item in result["anyOf"]]
    return result


class GeminiProvider:
    def __init__(self, key: str, settings: Settings):
        self.key = key
        self.settings = settings

    def client(self, timeout: float):
        return genai.Client(
            api_key=self.key,
            vertexai=False,
            http_options=types.HttpOptions(
                timeout=int(timeout * 1000),
                retry_options=types.HttpRetryOptions(attempts=1),
            ),
        )

    async def generate(
        self,
        model: str,
        instructions: str,
        data: str,
        schema: type[BaseModel],
        *,
        audio: bytes | None = None,
    ) -> ModelResponse:
        try:
            async with self.client(self.settings.ai_timeout_seconds).aio as client:
                response = await client.models.generate_content(
                    model=model,
                    contents=(
                        [data, types.Part.from_bytes(data=audio, mime_type="audio/wav")]
                        if audio is not None
                        else data
                    ),
                    config=types.GenerateContentConfig(
                        system_instruction=instructions,
                        response_mime_type="application/json",
                        response_json_schema=gemini_schema(schema.model_json_schema()),
                        max_output_tokens=self.settings.ai_max_output_tokens,
                    ),
                )
        except errors.APIError as exc:
            raise gemini_failure(exc) from None
        except httpx.TimeoutException:
            raise ProviderFailure("ai_timeout", 504) from None
        except httpx.TransportError:
            raise ProviderFailure("ai_unavailable", 503) from None
        usage = response.usage_metadata
        candidate = response.candidates[0] if response.candidates else None
        return ModelResponse(
            response.text if candidate and candidate.finish_reason == "STOP" else None,
            response.model_version,
            usage.prompt_token_count if usage else None,
            ((usage.candidates_token_count or 0) + (usage.thoughts_token_count or 0))
            if usage
            else None,
            str(candidate.finish_reason) if candidate else None,
        )

    async def available(self, models: set[str]) -> bool:
        async with self.client(4).aio as client:
            for model in sorted(models):
                result = await client.models.get(model=model)
                if "generateContent" not in (result.supported_actions or []):
                    return False
        return True


def configured_provider(settings: Settings) -> Provider | None:
    if settings.ai_provider == "gemini":
        key = settings.gemini_api_key
        return GeminiProvider(key.get_secret_value(), settings) if key else None
    key = settings.openai_api_key
    return OpenAIProvider(key.get_secret_value(), settings) if key else None


def configured_models(settings: Settings) -> tuple[str, str]:
    if settings.ai_provider == "gemini":
        return settings.gemini_model, settings.gemini_verifier_model
    return settings.openai_model, settings.openai_verifier_model
