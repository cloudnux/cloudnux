---
"@cloudnux/core-cloud-provider": minor
"@cloudnux/local-cloud-provider": minor
"@cloudnux/cloud-sdk": minor
"@cloudnux/cli": minor
---

Add a `storage` entrypoint trigger: invoke a function directly when an object is created or removed in a bucket, the dev server counterpart of S3 Event Notifications invoking a Lambda directly (no queue or topic in between).

```json
{ "trigger": { "type": "storage", "options": { "bucket": "invoices", "event": "created", "prefix": "uploads/" } }, "handler": "processInvoice" }
```

- `options.event` is `"created"` or `"removed"`; `prefix`/`suffix` narrow which keys match, same semantics as S3.
- A failed invocation is retried up to 3 times with exponential backoff and never fails the write or delete that triggered it.
- `handler` can also be `"queue:<name>"` or `"topic:<name>"` instead of a module path, forwarding the event straight to a local queue or topic with no user function involved — the dev server's equivalent of an S3 bucket notification targeting SQS/SNS directly. An unknown scheme or an empty name fails the build with a clear error rather than a runtime "module not found".
- `entrypoint.schema.json` validates the trigger shape and the `handler` format for `storage` entries.

This replaces the old queue/topic notification-rule system (`notifications.metadata.json`, the dev console's Notifications panel), which was two separate mechanisms reacting to the same event — see the companion changeset removing it.
