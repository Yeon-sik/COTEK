# SOMA agent development baseline

Read each repository's local AGENTS.md and approved domain contracts first. The standalone SOMA repository will be the shared policy source; this staging document is not a substitute for product-specific constraints.

- Work in branches and small reviewable commits; never rewrite or delete unmerged branches without audit.
- Separate brand display strings from durable technical identifiers. Keep existing applicationId, bundle ID, signing, local DB and persisted identifiers, auth redirects and versioned API/JSON contracts.
- Avoid broad mechanical replacements. Preserve historical evidence and immutable migrations. Do not alter private user data or publish secrets.
- One domain owner, read-only cross-product projections unless an explicit owner-approved API contract allows writes.
- Require builds, tests and regression checks appropriate to each platform. Report actual test evidence, distinguish simulation, physical devices and production verification.
- For integration: compare commits and content, reconcile divergent branches, use normal merge history where supported, and do not bypass failing CI or protections. Keep drafts until safe.
- New dependencies, shared SDK, monorepo conversion, live database migration and destructive operations require an explicit design/review gate.
