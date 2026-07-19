"""Translation service."""

from dataclasses import dataclass

from src.domain.translation import TranslationResult, TranslationSegment
from src.infrastructure.ai.translation.adapter import TranslationPort, get_translation_adapter


@dataclass
class TranslationService:
    adapter_type: str = "nllb"

    def __post_init__(self) -> None:
        self._adapter: TranslationPort | None = None

    @property
    def adapter(self) -> TranslationPort:
        if self._adapter is None:
            self._adapter = get_translation_adapter(self.adapter_type)
        return self._adapter

    async def translate(self, text: str, source_lang: str, target_lang: str) -> TranslationResult:
        translated = await self.adapter.translate(text, source_lang, target_lang)
        return TranslationResult(
            text=translated,
            source_lang=source_lang,
            target_lang=target_lang,
            segments=[
                TranslationSegment(
                    index=0,
                    text=translated,
                    source_lang=source_lang,
                    target_lang=target_lang,
                )
            ],
        )

    async def translate_segments(
        self, segments: list[dict], source_lang: str, target_lang: str
    ) -> list[dict]:
        return await self.adapter.translate_segments(segments, source_lang, target_lang)
