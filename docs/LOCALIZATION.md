# Amharic interface (localization)

The web app is fully usable in **Amharic (አማርኛ)** and English. All Amharic text was written by the development team (not a native-speaker translator), so it **needs native-speaker review before launch** — see "Review" below.

## How the language is chosen

1. The **EN | አማ** switch (header of the app, sign-in pages, landing page and legal pages) sets the `rv_lang` cookie for a year.
2. With no cookie, the browser's language decides (`Accept-Language`: `am…` → Amharic).
3. Signed in with no cookie, the app follows the profile language.
4. A signed-in switch, the language choice in onboarding and the Language setting all also save the profile language, so there is one language setting. **Notifications, push and Telegram messages, and notification emails** are written in the profile language when they are created; older notifications stay in the language they were written in.
5. **Sign-up stores the language the person was using** (switch cookie, else browser) as their profile language, so the confirmation email, or the first message in Telegram, arrives in it.

## Emails

Every email goes out in the **recipient's profile language**: sign-up confirmation, "you already have an account", password reset, the email-change messages (to the old and the new address) and notification emails (`apps/api/src/modules/mail/auth-emails.ts`, `notifications/messages.ts`). A notice to an account's owner never follows the language of whoever triggered it — for example, someone signing up in English with an Amharic speaker's address sends that owner an Amharic notice. Names, usernames and masked addresses are inserted as they are.

The **content language** is separate: the Studio, meme editor and video wizard each have their own "language of the banter/video" control (defaulting to the profile language), because fans often create in one language while using the app in the other.

## What is translated

- Every screen fans use: landing, sign-up/sign-in and email links, onboarding, home, explore, communities, battles, profile, Studio, meme editor, video wizard, editor and render, creations, notifications, settings, billing, post page, 404/error pages, dialogs, toasts and empty states.
- Page title and description, `<html lang>`, and accessible names (`aria-label`s).
- API errors (by error code), form validation messages, job progress and failure messages, credit-history descriptions and data-source labels. These come from the API in English and are translated in the browser (`src/i18n/errors.ts`, `src/i18n/data.ts`).
- Dates (Addis Ababa time, 24-hour clock — "18:00", not the 12-hour or Ethiopian clock), countdowns, relative times and prices in birr (`src/i18n/format.ts`).
- Club and league names use their stored Amharic names where they exist; badges have Amharic names (`packages/shared/src/badges.ts`).

## Deliberately not translated

- **Admin console** — staff tool, English only.
- **Terms, privacy notice and community rules** — English only until a lawyer-reviewed Amharic version exists; Amharic visitors see a notice saying so.
- **People's content** — posts, comments, names, community and battle titles stay as their authors wrote them.
- Things the API writes as free text that are not in the fixed lists above (for example an admin's typed reason for a credit grant).

## Fonts

- Amharic interface text: **Abyssinica SIL** (SIL Open Font License), self-hosted from the bundle via `@fontsource/abyssinica-sil` (Ethiopic glyphs only). It has a single regular weight; bold text uses the browser's synthesized bold. **Noto Sans Ethiopic** is the fallback.
- Meme and video captions keep **Noto Sans Ethiopic**, matching what the server renders into exported images and videos.
- Arabic captions in clip mashups are in **DejaVu Sans Bold** (Bitstream Vera licence, next to it). Noto Sans Arabic draws an empty box in every لا when FFmpeg writes it; the image check in `infra/docker/clips-check.cjs` would notice.

## Videos in more languages than the app

The app is in English and Amharic. Clip mashups can also be in Afaan Oromo, Arabic, French and Spanish ([CLIPPING.md](CLIPPING.md#languages)). Their words are in `packages/shared/src/tongues/`, one file per language: captions, commentary lines, labels, format words. They were written by the development team, not by native speakers: have one read each file before promoting the language, Afaan Oromo first, together with that language's words in `apps/api/src/modules/moderation/rules.ts`. A new language is a file there, a line in `languages.ts`, voices, and moderation words; the tests say what is missing.

## Adding or changing a string

Strings live in `apps/web/src/i18n/messages/*.ts` as `[english, amharic]` pairs, or pairs of functions for text with values (`(n: number) => \`${n} credits\``). Components read them with `useT()` (client) or `pick(dict, (await requestLocale()).locale)` (server).

The compiler refuses a missing pair, and `pnpm -F @sceneai/web test` (also in CI) fails if any Amharic string is empty, not in Ethiopic script, identical to the English, missing a value the English shows, or if the API gains an error code or job message without Amharic.

## Review by native speakers

```bash
pnpm -F @sceneai/web i18n:export amharic-review.csv
```

writes every string — 3,058 at the time of writing, including API errors, validation, job messages and badges — with columns `key, english, amharic, placeholders, reviewer_ok, suggested_amharic, notes`. Values shown as `{1}`, `{2}` are filled in at run time. Ask 2–3 reviewers to mark each row and suggest fixes; then edit the message files.

## Tests

- Unit (`src/i18n/dict.test.ts`): dictionary shape, Ethiopic script, placeholders, API error-code and job-message coverage, locale detection, formatting.
- E2E (`e2e/amharic.spec.ts`): the switch and its persistence; browser-language default; Amharic API errors and validation; all 12 main signed-in screens in Amharic with no interface label left in English and no WCAG 2.1 AA violations (axe).
