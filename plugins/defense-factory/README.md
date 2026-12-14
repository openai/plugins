# Daybreak Security Policy

This edition of Daybreak provides one skill for Codex users signed in with an API key.
It helps maintainers write and review `SECURITY.md` in a local checkout. It requires
no Daybreak Cloud connection, GitHub integration, or separate runtime. It does
not run scans or submit reports.

Choose **Define Security Policy** in the skill picker or mention the skill in chat.

- `$defense-factory:define-security-policy Draft a SECURITY.md using our release policy and contributor guide. Show the draft in chat.`
- `$defense-factory:define-security-policy Review our reporting instructions for clarity and list any decisions we still need to make. Leave files unchanged.`

If a contact or support commitment is missing, the skill asks for confirmation
or flags the decision in the draft. It never sends messages on your behalf.
