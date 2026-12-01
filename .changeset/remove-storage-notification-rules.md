---
"@cloudnux/local-cloud-provider": minor
"@cloudnux/dev-console": minor
---

Remove local storage notification rules.

Rules and direct storage-trigger functions (the `storage` entrypoint trigger, see `storage-local-upload-endpoint`) were two separate mechanisms reacting to the same event: an object being created or removed in a bucket. Keeping both meant every write had to go through two independent dispatch paths, and only one of them had retries.

- Removed `notifications.metadata.json`-backed rules, the `GET/POST /console/storage-notifications` and `DELETE /console/storage-notifications/:id` routes, and the Notifications section of the dev console's Storage page.
- `storage.parseObjectCreated()` is unaffected for buckets using the `storage` trigger; it is no longer populated by rule-based delivery.
- A rule that only forwarded a message to a queue or topic (no custom logic) has no replacement yet: wiring a storage trigger straight to a queue without writing a handler function is tracked separately.
