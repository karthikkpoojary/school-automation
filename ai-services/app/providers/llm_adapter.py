from abc import ABC, abstractmethod
from typing import Any
from app.core.config import Settings


class LlmProviderAdapter(ABC):
    @abstractmethod
    def provider_name(self) -> str: ...

    @abstractmethod
    def is_configured(self) -> bool: ...

    @abstractmethod
    async def generate_structured(
        self, system_prompt: str, user_prompt: str, max_tokens: int
    ) -> dict[str, Any]: ...


class EnvConfiguredLlmAdapter(LlmProviderAdapter):
    """Routes LLM calls to the provider configured via LLM_PROVIDER env var."""

    def __init__(self, settings: Settings) -> None:
        self._settings = settings

    def provider_name(self) -> str:
        return self._settings.llm_provider

    def is_configured(self) -> bool:
        p = self._settings.llm_provider.lower()
        if p == "openai":
            return bool(self._settings.llm_api_key)
        if p == "anthropic":
            return bool(self._settings.anthropic_api_key)
        if p == "gemini":
            return bool(self._settings.gemini_api_key)
        if p == "azure_openai":
            return bool(self._settings.azure_openai_api_key and self._settings.azure_openai_endpoint)
        return bool(self._settings.llm_base_url)

    async def generate_structured(
        self, system_prompt: str, user_prompt: str, max_tokens: int
    ) -> dict[str, Any]:
        if not self.is_configured():
            return {
                "status": "AWAITING_CREDENTIALS",
                "provider": self.provider_name(),
                "model": self._settings.llm_model,
                "answer": None,
                "message": "LLM provider credentials are not configured; escalate to staff.",
            }
        # External API dispatch implemented in Phase 5 with provider SDK/httpx
        return {
            "status": "READY",
            "provider": self.provider_name(),
            "model": self._settings.llm_model,
        }
