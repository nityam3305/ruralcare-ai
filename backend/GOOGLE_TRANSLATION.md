# Optional Google Translation

Google Cloud Translation Basic v2 is an optional utterance-only language bridge. It is disabled by default and is never a triage, diagnosis, treatment, symptom-ID, or verification authority.

Environment variables:

- `GOOGLE_TRANSLATION_ENABLED=false`
- `GOOGLE_TRANSLATE_API_KEY=`
- `GOOGLE_TRANSLATION_TIMEOUT_MS=3000` (bounded to 4000 ms)

The backend continues with existing local templates and clinical logic when translation is disabled, offline, unavailable, malformed, timed out, rate-limited, or unauthenticated. Never expose the API key through a frontend variable.

The opt-in live check is `node evaluation/runGoogleTranslationLiveEvaluation.js`, run from `backend` after setting the two required variables in the current shell. It sends only its four fixed demonstration utterances and never downloads models or modifies application data.
