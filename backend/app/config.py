from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    database_url: str = "postgresql://postgres:postgres@localhost:5433/peerprep"
    jwt_secret: str = "dev-insecure-secret-change-in-production"
    jwt_expire_hours: int = 168
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"
    grace_sec: int = 15

    # P1: LiveKit
    livekit_url: str = "ws://localhost:7880"
    livekit_api_key: str = "devkey"
    livekit_api_secret: str = "secretsecretsecretsecretsecret12"
    livekit_enforce_join_window: bool = False
    livekit_early_join_minutes: int = 10

    # P1: Judge0
    judge0_url: str = "http://localhost:2358"
    judge0_fallback_mock: bool = True

    # P1: inkling-2-mini AI Evaluator
    inkling_api_base: str = "https://integrate.api.nvidia.com/v1"
    inkling_api_key: str = ""
    inkling_model: str = "inkling-2-mini"

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


settings = Settings()
