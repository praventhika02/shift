from typing import Literal, Self
from urllib.parse import urlsplit

from pydantic import Field, HttpUrl, SecretStr, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="SHIFT_", env_file=".env", extra="ignore")

    environment: Literal["development", "test", "production"] = "development"
    log_level: Literal["DEBUG", "INFO", "WARNING", "ERROR"] = "INFO"
    allowed_origins: list[str] = ["http://localhost:3000", "http://127.0.0.1:3000"]
    supabase_url: HttpUrl | None = None
    supabase_publishable_key: SecretStr | None = None
    supabase_secret_key: SecretStr | None = None
    ai_provider: Literal["gemini", "openai"] = "gemini"
    gemini_api_key: SecretStr | None = None
    gemini_model: str = Field(default="gemini-3.5-flash-lite", min_length=1)
    gemini_transcription_model: str | None = None
    gemini_fallback_model: str | None = None
    gemini_verifier_model: str = Field(default="gemini-3.5-flash-lite", min_length=1)
    openai_api_key: SecretStr | None = None
    openai_model: str = Field(default="gpt-4.1-mini", min_length=1)
    openai_verifier_model: str = Field(default="gpt-4.1", min_length=1)
    openai_transcription_model: str = Field(default="gpt-4o-mini-transcribe", min_length=1)
    max_upload_bytes: int = Field(default=10_485_760, gt=0, le=10_485_760)

    ai_timeout_seconds: float = Field(default=45, ge=1, le=60)
    ai_retries: int = Field(default=1, ge=0, le=1)
    ai_max_input_bytes: int = Field(default=180000, ge=4000, le=300000)
    ai_max_output_tokens: int = Field(default=6500, ge=1000, le=12000)
    challenge_rounds: int = Field(default=2, ge=1, le=2)

    @field_validator(
        "supabase_url", "supabase_publishable_key", "supabase_secret_key", "openai_api_key",
        "gemini_api_key", "gemini_fallback_model",
        mode="before",
    )
    @classmethod
    def empty_is_unset(cls, value: object) -> object:
        return None if isinstance(value, str) and not value.strip() else value

    @field_validator("allowed_origins")
    @classmethod
    def validate_origins(cls, origins: list[str]) -> list[str]:
        for origin in origins:
            url = urlsplit(origin)
            if (
                url.scheme not in {"http", "https"} or not url.hostname
                or origin != f"{url.scheme}://{url.netloc}" or url.username or url.password
                or "*" in origin
            ):
                raise ValueError("Provide explicit HTTP origins without paths or wildcards")
        return origins

    @model_validator(mode="after")
    def validate_services(self) -> Self:
        if bool(self.supabase_url) != bool(self.supabase_publishable_key):
            raise ValueError("Supabase URL and publishable key must be configured together")
        if self.supabase_secret_key and not self.supabase_url:
            raise ValueError("A Supabase secret key requires project configuration")
        if self.supabase_url:
            url = self.supabase_url
            if url.username or url.password or url.query or url.fragment or url.path != "/":
                raise ValueError("Supabase URL must be the project origin")
        if self.environment == "production":
            if self.supabase_url and self.supabase_url.scheme != "https":
                raise ValueError("Production Supabase URL requires HTTPS")
            if any(not origin.startswith("https://") for origin in self.allowed_origins):
                raise ValueError("Production CORS origins require HTTPS")
        return self
