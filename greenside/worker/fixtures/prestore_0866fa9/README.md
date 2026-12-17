# Pre-STORE worker (production 0866fa9), test fixture only

The exact worker source of the production build that preceded the STORE storage layer (`git show 0866fa9:greenside/<path>`
for each file its bundle includes; nothing edited). `worker/store_rollback_test.mjs` bundles it as
`prestore_bundle.mjs` (gitignored) and runs it against the SAME persisted Durable Object storage as the current
build, to prove upgrade -> downgrade -> re-upgrade safety with the real old implementation. Never deployed, never
imported by the app. Regenerate: see the STORE2 section of `docs/review/storage2/NOTES.md`.
