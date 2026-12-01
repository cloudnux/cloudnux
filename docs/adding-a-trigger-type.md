# Adding a new trigger type

Checklist of every place that needs to change to add a new trigger type (e.g. `storage`), written from doing it once. Follow it top to bottom; each layer depends on the one above it.

## 1. Core contract — `packages/cloud-providers/core`

- **`src/entrypoint/<trigger>.ts`** (new file): the manifest-facing shape.
  ```ts
  export type <Trigger>Trigger = {
      type: "<trigger>",
      options: { /* whatever this trigger needs to match/configure */ }
  }
  export type <Trigger>Entry = BaseEntry<<Trigger>Trigger>
  ```
- **`src/entrypoint/index.ts`**: `export * from "./<trigger>"` and add `<Trigger>Entry` to the `Entry` union.
- **`src/entrypoint/base.ts`**: add the new kind to `HandlerType` (e.g. `"Storage"`). This is the `type` discriminant on the runtime `FunctionContext`, separate from the manifest's lowercase `trigger.type`.
- **`src/services/functions.ts`**: define `<Trigger>Request`, `<Trigger>Response`, `<Trigger>FunctionContext` (= `FunctionContext & { type: "<Trigger>", request, response }`), and add `create<Trigger>Request` / `build<Trigger>Response` to the `FunctionsService` interface. Every provider (local, aws, azure) implements these two methods for its own runtime shape (local: a plain message object; aws: the real event record).

## 2. Provider implementation — one per cloud provider (start with `local`)

- **`src/<trigger>-plugin/types.ts`**: the manager type the provider's runtime uses internally (registration shape, registry shape, dispatch handler signature), plus the Fastify `declare module 'fastify'` augmentation so `app.<trigger>s` is typed.
- **`src/<trigger>-plugin/<trigger>s.ts`** (or similar): **plain functions**, not a class or closure factory — `register(registry, entry)` / `match(registry, ...)`. The registry is passed in explicitly; no module-level singleton state in this file (established by `queue-plugin`, confirmed again here).
- **`src/<trigger>-plugin/plugin.ts`**: the Fastify plugin. Owns the actual registry instance (`const registry: XRegistry = {}` inside the plugin factory) and does `app.decorate("<trigger>s", { register: (e) => register(registry, e), match: (...) => match(registry, ...) })`.
- **`src/services/<trigger>.ts`**: module-level `let _manager: XManager | null = null` + `export function set<Trigger>Manager(m) { _manager = m }`, mirroring `services/invoke.ts`. This is how a Fastify-plugin-local registry becomes reachable from the non-Fastify services layer — **not** a cross-bundle import, since each plugin is its own `tsup` entrypoint. If dispatch needs a small pure helper that already exists in another plugin (e.g. `calculateBackoffDelay` in `queue-plugin/core.ts`), **copy it locally** rather than importing across the bundle boundary.
- **`src/router/index.ts`**: in the `onReady` hook, `set<Trigger>Manager(fastify.<trigger>s)`, alongside the existing `setInvokeManager`/`setWebSocketManager` calls.
- **`src/services/functions.ts`** (provider-specific, not core): implement `create<Trigger>Request` / `build<Trigger>Response` for this provider's runtime message shape.

A trigger's handler failing must **never** fail the operation that fired it (write/delete/etc.) — catch at the dispatch call site, not by trusting the handler to be well-behaved. If retries make sense, keep the retry/backoff logic local to this file too, not shared.

## 3. SDK layer — `packages/sdk/src/services/functions/<trigger>/`

- **`create-<trigger>-context.ts`**: builds the mutable `response` object and the `success()`/`error()`/`serverError()`/`notFound()` closures over it, returns the `<Trigger>FunctionContext`.
- **`handler.ts`**: the exported `<trigger>Handler(handler, ...args)` — calls `cloudFunctions().create<Trigger>Request(...args)`, builds the context, awaits the user's `handler(context)`, calls `cloudFunctions().build<Trigger>Response(context)`.
- **`packages/sdk/src/services/functions/index.ts`**: `export * from "./<trigger>/handler"`. **Easy to miss** — the handler can exist, compile, and still not actually be importable from `@cloudnux/cloud-sdk` if this barrel export is forgotten (happened with `storageHandler` this round).

## 4. CLI codegen

- **`packages/cli/src/assets/templates/local/module.ts.ejs`**: new `<%_ if(entry.trigger.type === "<trigger>") { _%>` branch, registering against the local provider's manager (`app.<trigger>s.register(...)`) and calling `<trigger>Handler(src["<%= entry.handler %>"], ...)`. Make sure the handler is actually imported at the top of the template (same barrel-export trap as above, just at the codegen level) and that any logic more complex than a one-liner (parsing a scheme out of `handler`, computing a derived name, etc.) is a named helper in `transform-module.ts`'s `helpers` object, called as `$$helperName(...)` from the template — not inlined into the `.ejs`, following the existing `$$convertRouteParamstoFastifyRouteTemplate` pattern.
- **AWS** (when that provider is wired up): the equivalent branch in `entrypoint-triggers.tf.ejs` + a new Terraform module under `.deploy/aws/<trigger>/`, and a `<trigger>: "../.deploy/aws/<trigger>"` entry in `transform-trigger-template.ts`'s `tfModules` map.

## 5. Manifest schema — `packages/cli/src/assets/schema/entrypoint.schema.json`

This is **hand-maintained**, not generated from the TS types — nothing fails the build if it's skipped, which is exactly how `storage` went unnoticed for a while. For a new trigger:
- Add a `<Trigger>Trigger` definition (mirroring the TS `options` shape) and any new enums it needs.
- Add the trigger's `type` string to `Trigger.properties.type.enum`, and a matching branch to `Trigger.allOf` (`if type === "<trigger>" then $ref #/definitions/<Trigger>Trigger`).
- If the trigger supports a non-function `handler` shorthand (like `queue:`/`topic:`), add an `Entry`-level `allOf`/`if`/`then` keyed on the sibling `trigger.type`, constraining `handler` with a `pattern`. Schema `pattern` can only validate the *shape* of the string (a known scheme, a non-empty name) — it cannot validate that the named queue/topic/function actually exists elsewhere in the manifest or in the target cloud account. That cross-reference check belongs in the CLI's own build-time validation (e.g. the same helper that parses the scheme), not in the schema.

## 6. Changeset

Add a `.changeset/*.md` entry describing the new trigger — `@cloudnux/core-cloud-provider` plus whichever providers implement it.

## Pitfalls hit doing this for `storage`

- A module-level global inside a plugin-internal file instead of an explicit registry parameter — silent until two instances of the plugin exist (tests, mainly).
- Fastify decorator key, the `declare module 'fastify'` augmentation key, and the `router/index.ts` access key all have to be the *exact same string*; a mismatch compiles fine and only breaks at runtime (`undefined`).
- `npm run build` (tsup, with `dts: true` per entrypoint) type-checks in a way plain `tsc --noEmit` on the whole package can miss nuances of (separate bundles, separate dependency graphs) — don't declare a change "building fine" without actually running the real build command.
- The SDK barrel export (`functions/index.ts`) and the codegen template's import line are two separate places a new handler needs to be wired in before it's actually reachable — both were missed for `storage` and only surfaced when checked explicitly, not via `tsc --noEmit` (which only checks the file that imports it, not whether the overall chain resolves at the package-export boundary. In this case the type-only re-export masked it, since TS still resolved the type through the unused import).
