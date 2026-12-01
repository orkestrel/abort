# Abort

How does `Abort` compose optional parent signals at construction and resolve own and parent cancellations across transitions?

## Reading

- Each row is one rule: every non-blank condition cell must match for the row to fire.
- Blank condition cells impose no restriction on that column.
- `holds` rows describe implemented behavior verified against `'ruled'` and `'today'`.
- `owed <unit>` rows record target behavior not yet delivered; `out` rows are retired.

## Axes

| column       | part      | from                                                                                               |
| ------------ | --------- | -------------------------------------------------------------------------------------------------- |
| surface      | condition | `construct` (parent linking) or `transition` (abort lifecycle)                                     |
| parentSignal | condition | Parent signal state at construction (`absent`, `live`, `alreadyAborted`)                           |
| from         | condition | Current abort state (`active`, `aborted`)                                                          |
| event        | condition | Cancellation trigger (`abortOmitted`, `abortUndefined`, `abortFalsy`, `abortValue`, `parentAbort`) |
| initial      | outcome   | Constructed state (`active`, `aborted`)                                                            |
| signalKind   | outcome   | Whether `signal` is the own controller signal or linked (`own`, `composite`)                       |
| to           | outcome   | Resulting abort state (`active`, `aborted`)                                                        |
| reason       | outcome   | Resulting reason verdict (`defaultError`, `kept`, `parentReason`, `unchanged`)                     |
| fired        | outcome   | Whether abort listener fired (`once`, `"none"`)                                                    |

## Construction

| id      | surface   | parentSignal   | initial | signalKind | why                                                                                           | state | today |
| ------- | --------- | -------------- | ------- | ---------- | --------------------------------------------------------------------------------------------- | ----- | ----- |
| abort-1 | construct | absent         | active  | own        | Without a parent signal Abort starts active and exposes the controller own signal directly.   | holds |       |
| abort-2 | construct | live           | active  | composite  | With a live parent signal Abort starts active and exposes a composite AbortSignal.any link.   | holds |       |
| abort-3 | construct | alreadyAborted | aborted | composite  | With an already aborted parent signal Abort is born aborted with the composite parent signal. | holds |       |

## Transitions

| id      | surface    | from    | event                                                                     | to      | reason       | fired  | why                                                                                         | state | today |
| ------- | ---------- | ------- | ------------------------------------------------------------------------- | ------- | ------------ | ------ | ------------------------------------------------------------------------------------------- | ----- | ----- |
| abort-4 | transition | active  | abortOmitted \| abortUndefined                                            | aborted | defaultError | once   | On active abort without a defined reason transitions to aborted with a default AbortError.  | holds |       |
| abort-5 | transition | active  | abortFalsy                                                                | aborted | kept         | once   | On active abort with a defined falsy reason preserves null, 0, empty string, false, or NaN. | holds |       |
| abort-6 | transition | active  | abortValue                                                                | aborted | kept         | once   | On active abort with a string or object reason keeps that exact value and fires once.       | holds |       |
| abort-7 | transition | active  | parentAbort                                                               | aborted | parentReason | once   | On active linking a live parent propagates parent cancellation and reason downstream.       | holds |       |
| abort-8 | transition | aborted | abortOmitted \| abortUndefined \| abortFalsy \| abortValue \| parentAbort | aborted | unchanged    | "none" | Once aborted subsequent own or parent cancellations keep the first reason without refiring. | holds |       |
