# Nightingale's Hub AI cost controls

## Current operating mode

Paid AI calls are disabled by default. The Supabase Edge Functions check the server-side
`AI_FEATURES_ENABLED` secret and only call paid AI providers when its value is exactly
`true`. If the secret is absent, AI features remain paused.

This keeps core platform workflows independent of OpenAI API credits:

- Students can read published Knowledge Library resources.
- Global Administrators can review and publish resources through the recorded human-review workflow.
- Student study-material uploads can still be stored, screened, and processed for permitted non-AI extraction/concept workflows. Automatic simplified notes and practice-question generation are skipped while AI is paused.
- Evidence references can be collected without claiming an automated semantic assessment has passed.

The following optional AI features are paused while the switch is off:

- Assignment Research AI responses.
- AI Nursing Tutor responses and AI-generated marking schemes.
- Automatic simplified notes and question generation for uploaded study materials.
- AI generation of central Knowledge Library resources.
- AI-based semantic assessment of knowledge claims.
- AI-based Knowledge Library quality evaluation.

## Re-enable only after budgeting

To enable paid AI calls, an authorised project administrator must set the Supabase Edge Function
secret `AI_FEATURES_ENABLED=true` and ensure a valid API key, model access, usage budget and
spending limits are in place. To pause again, unset the secret or set it to `false`.

Do not put API keys in frontend environment variables, source code, GitHub, or student-facing
settings. Never ask users to paste API keys into support conversations.

## Knowledge Library publication without paid AI

Publishing requires a Global Administrator to review the full resource and explicitly attest to:

1. Privacy: no patient-identifying or private personal information.
2. Source rights: authorship, licence and redistribution permission are verified.
3. Medical relevance: the material is relevant to nursing, medicine or healthcare learning.
4. Educational value: the content is accurate and useful for the intended learners.
5. Clinical safety: no dangerous or seriously misleading clinical instructions.

The server also screens for common personal identifiers and verifies provenance records.
The human reviewer, review method, flags and publication outcome are recorded in
`audit_events`. Human review is not represented as an AI assessment.

Formatting, grammar, essay structure or citation style alone must not be used as grounds
for rejection. Clinical-safety and source-rights requirements remain mandatory.
