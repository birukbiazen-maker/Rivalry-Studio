# AI orchestration

SceneAi uses **specialised, controlled workflows**, not one autonomous agent. Each capability has a fixed prompt, a strict output schema, validation, moderation, cost accounting and a failure policy.

## Capabilities

| Capability | Where | Model I/O |
|---|---|---|
| Intent & context retrieval | `studio.service.ts`, `video.service.ts`, `FootballService.contextFacts` | Deterministic: clubs resolved from ids; fixture facts fetched from cached provider data with source + timestamp; for a match that is over, `FootballService.played` adds how it went for the fan's club, and the script opens with the real score; for a video that answers a post, `answeredPost` adds the words of that post as it was published (at most 700 characters), marked as another fan's text: no instructions and no facts |
| Creative concept / comedy writing | `StudioService.generateIdeas` + `prompts.ts#COMEDY_SYSTEM` | Structured output `aiIdeasResponseSchema` (title, text, memeTop, memeBottom, visualConcept, factRefs) |
| Amharic localisation | Built into the comedy and storyboard system prompts (native Amharic writing rules, Ethiopic punctuation, cultural references, caption length limits) | Validated by Ethiopic script ratio |
| Script + storyboard | `MediaProcessor.storyboard` + `STORYBOARD_SYSTEM` | `aiStoryboardSchema` (scenes with narration, caption, visualPrompt, duration, motion, transition, optional `pitchMoment`, `fanScene`, `lines` and `chant`, factRefs); durations fitted to the target length. The writer puts one scene on the pitch (two from 8 scenes): that scene becomes the moment's animated key beat, a labelled cartoon simulation whose poster is drawn for free; it also sets one scene off the pitch (`fanScene`: the fans' reaction, usually near the end), animated the same way. In a Fan chant video one scene (two from 45 seconds) is a chant instead: `chant`, a leader's call and the crowd's answer in original words, moved to the stand when it was written for a place without a crowd; one too long to shout in a scene is only narrated. One scene (two from 45 seconds; in a Character episode every scene but the action) is a conversation: `lines`, 2–3 short ones, each with its speaker. The scene's narration is then set to the same words, so moderation and the language check read them, and a conversation written for a place without two people facing each other moves to the coffee house. Each gets at least its animation's length, taken from the longest picture scenes so the total holds |
| Visual prompt generation | Storyboard `visualPrompt` per scene, editable by the user | Fed to the image provider with style/palette guardrails |
| Image generation | `ImageProvider` | PNG at the target aspect |
| Voice generation | `SpeechProvider` | WAV + duration; a chant's words are spoken one by one, stretched to their beats and multiplied into a crowd by `chant-voice.ts`, never by the voice service; scene lengthened within budget, otherwise time-compressed at render |
| Video assembly | `RenderProcessor` + `renderer.ts` | FFmpeg filter graph |
| Moderation | `ModerationService` | Rules always; optional `classifierSchema` model verdict |
| Output validation | `validation.ts`, storyboard checks | Fact-ref whitelist, language/script check, moderation, schema |

## Providers

| Interface | Production adapter | Development adapter | Status |
|---|---|---|---|
| `TextProvider` | `AnthropicTextProvider` — official `@anthropic-ai/sdk`, `client.beta.messages.parse` with `betaZodOutputFormat`, model from `AI_TEXT_MODEL` (default `claude-opus-5-5`), explicit `effort`, prompt-cached system block, **server-side refusal fallbacks** (`fallbacks: "default"`), typed error mapping, timeout + concurrency cap | `DevTextProvider` — offline bilingual comedy templates | Claude adapter implemented, **not exercised against the live API** (no key here). Dev engine used in all tests |
| `TextProvider` (alternative) | `OpenAICompatibleTextProvider` — OpenAI Chat Completions over `fetch`, for `openai` (api.openai.com) and `openai-compatible` endpoints (NVIDIA build.nvidia.com / NIM, vLLM, …). JSON requested per `AI_TEXT_JSON_MODE` (`json_schema` / `json_object` / `prompt`, schema derived from the same Zod schema), reasoning blocks and code fences stripped, **every reply validated with Zod** and given one repair turn with the validation errors; 429/5xx/connection errors retried with backoff; refusals and `content_filter` mapped to a user-safe decline; cost from `AI_TEXT_PRICE_*` | — | Implemented and tested against a stubbed server (request shape, modes, repair, retries, errors, Studio + moderation end to end); **never run against OpenAI or NVIDIA** |
| `ImageProvider` | `OpenAIImageProvider` (REST, guardrailed prompt, crop to frame) for `openai` and `openai-compatible` (any service with OpenAI's Images API: `AI_IMAGE_BASE_URL`, `AI_IMAGE_API_KEY`, `AI_IMAGE_MODEL`; inline or linked pictures; errors log the service's reason and the setting to check) | `DevIllustratorProvider` — original procedural vector scenes rendered with resvg | OpenAI adapter **not exercised live**; illustrator verified |
| `SpeechProvider` | `AzureSpeechProvider` (SSML; `am-ET-AmehaNeural`, `am-ET-MekdesNeural`, neural voices for English and, in clip mashups, Arabic, French and Spanish) | `EspeakSpeechProvider` (espeak-ng, all six languages; the only one with Afaan Oromo, which it speaks even where Azure does the others) | Azure **not exercised live**; espeak verified in renders |
| `VoiceCloneProvider` (“My voice”) | `AzureVoiceCloneProvider` — Azure personal voice (custom voice REST API 2026-01-01, requests as in Microsoft's own sample client: project, recorded consent the service checks, sample, then `mstts:ttsembedding` speech with `AI_VOICE_MODEL`) | `DevVoiceCloneProvider`: one robot voice for everyone, nothing leaves the computer (refused in production); `none` (default) hides the feature | Azure **tested against a stub only**: needs a paid resource Microsoft has approved. No official Amharic consent sentence was found, so an Amharic recording may be refused; the creator is then told to record in English |
| `VideoClipProvider` | `OpenAIVideoProvider` — OpenAI's video API (Sora: `POST /videos`, poll `GET /videos/{id}`, `GET /videos/{id}/content`), model `AI_VIDEO_MODEL` (default `sora-2`), guardrailed prompt (original cartoon characters only: no real people or likenesses, no crests, logos, text or dialogue), the scene's own generated picture as the first frame (never a fan's upload), only the creation request retried | `DevVideoProvider`: a moving test pattern stamped DEVELOPMENT STAND-IN (refused in production); `none` (default) hides the feature | OpenAI **tested against a stub only**, not exercised live here: needs a key and, at OpenAI, a verified organisation |
| `TranscribeProvider` | `OpenAITranscribeProvider` — `POST /audio/transcriptions` at OpenAI (default `gpt-transcribe`: words only, so each moment's sound is sent on its own, at most 4 at a time) or an `openai-compatible` server (Whisper: the whole sound once, `verbose_json` with times, pieces it takes for noise left out); a server without times is asked moment by moment; one that is in trouble is not asked further and what it already wrote down is kept | `none` (default): moments have no words | OpenAI **tested against a stub only**, not exercised live here |

Swapping a vendor is an adapter + an env switch; no other code changes.

## Words for other platforms

`posting/post-writer.ts` asks for a title, others to choose from, a description, hashtags and words for the thumbnail, from the video's own captions and lines (as material, not instructions). It counts as one of the day's texts and costs no credits. Another language, a score nobody mentioned or words moderation refuses are sent back once; after that the app's ready-made words are used and the day's text is given back. When the AI can't be reached the creator is told, keeps the words they have and gets the text back, too.

## Guardrails

- **Facts vs fiction.** Prompts list numbered FACTS with sources; the model may only state those, citing ids in `factRefs`. Validation rejects unknown ids. Projects record `isFictional` and `factSources`; the UI labels fiction and shows sources with retrieval time.
- **Safety.** System prompts forbid attacks on protected traits, threats, slurs, sexual content, real-person allegations, crests and likenesses. Inputs (custom angles, video ideas, image prompts) are moderated before any model call; outputs are moderated before the user sees them; failed ideas are dropped and one fresh pass is attempted.
- **Language.** Amharic results must be ≥55% Ethiopic letters; English results must not be Ethiopic. In clip mashups, which can also be in Afaan Oromo, Arabic, French and Spanish, captions and lines must be in the right letters and not in another of the six languages (`languageProblem`), and the AI is told to write fresh, not to translate.
- **Quotas & credits.** Text ideas consume a daily plan quota (atomic counter, released on failure). Images, storyboards, scene assets and renders are charged in credits at request time with idempotent keys and refunded on failure or cancellation.

## Reliability

`withTimeout` (abort on deadline), `withRetry` (exponential backoff + jitter, retryable errors only), a per-process `Semaphore` per vendor, BullMQ retries with backoff, `UnrecoverableError` semantics for non-retryable failures, and the stale-job reaper. Every job stores provider, model, input/output tokens and cost in micro-USD; the admin dashboard aggregates daily AI cost.

## Amharic quality — what still needs humans

The development templates and the Claude prompts were written for native-sounding Amharic, but **no native-speaker comedy review has been done**. Before launch, run an evaluation set (≥100 prompts across clubs, styles and intensities) graded by Amharic-speaking editors for naturalness, humour and safety, and tune prompts against it.
