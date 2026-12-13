from functools import lru_cache
from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    app_name: str = "EduOps AI & Optimisation Service"
    internal_ai_hmac_secret: str = "replace-with-shared-internal-service-secret"

    # Pluggable LLM provider config (never hardcoded)
    llm_provider: str = "openai"
    llm_model: str = "gpt-4o-mini"
    llm_api_key: str = ""
    llm_base_url: str = ""
    anthropic_api_key: str = ""
    gemini_api_key: str = ""
    azure_openai_endpoint: str = ""
    azure_openai_api_key: str = ""

    # Pluggable OCR & Speech
    ocr_provider: str = "paddleocr"
    speech_stt_provider: str = "whisper"
    speech_tts_provider: str = "google"

    # Safety flags
    face_recognition_global_enabled: bool = False
    autonomous_agent_global_enabled: bool = False
    ai_max_output_tokens: int = 1200

    model_config = {"env_file": ("../.env", ".env"), "extra": "ignore"}


@lru_cache
def get_settings() -> Settings:
    return Settings()
