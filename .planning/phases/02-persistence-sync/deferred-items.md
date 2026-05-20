# Phase 02 Deferred Items

Out-of-scope discoveries logged by executors. The owning plan's executor
fixes these as part of its own scope, not the discovering executor.

## From 02-02 executor (BackoffController + batch client)

### TypeScript errors in `src/lib/db/stores.ts` (owned by Plan 02-01)

`npm run check` reports 4 errors in `src/lib/db/stores.ts` at lines 69, 80,
87, 94 — `fromStore(liveQuery(...))` calls fail TypeScript: Dexie's
`Observable<T>` does not satisfy Svelte's `Readable<T>` interface because
`subscribe` returns a `Subscription` object instead of an `Unsubscriber`
function.

This is a Pitfall-6 / Open-Question-1 issue from `02-RESEARCH.md` (the exact
`fromStore` import path / signature in Svelte 5.55.7 is flagged LOW
confidence in the research).

**Recommended fix for 02-01 executor:**

Wrap `liveQuery(...)` to adapt its `Observable` shape to Svelte's
`Readable<T>` interface — either via a small `toSvelteStore<T>(observable)`
helper that returns `{ subscribe: (fn) => { const sub = observable.subscribe(fn); return () => sub.unsubscribe(); } }`, or by passing the raw observable through a `readable(initial, set => ...)` wrapper from `svelte/store`.

This was discovered by 02-02's `npm run check` run — 02-02 introduces no
errors of its own; all four error lines live in 02-01's `stores.ts`.
