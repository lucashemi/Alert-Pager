# Alert Pager

Domain model and unit tests for the **Pager Service** of an in-house alert notification system.
The exercise statement is kept verbatim in [`ORIGINAL-README.md`](ORIGINAL-README.md).

A monitored service fails and sends an alert. The pager opens an **incident**, notifies every target in the
first level of that service's escalation policy, and sets a 15-minute acknowledgement timer. If nobody
acknowledges before that timer fires, it escalates to the next level and sets another. An acknowledgement, or
a *service healthy* event from the console, ends the escalation.

![Architecture of the alerting system](architecture-diagram.png)

Per the exercise, **only the domain is implemented**. The interfaces between the domain and the outside world
are defined as ports; **no adapters are written**. There is no database, no queue, no HTTP layer and no
framework here — plain TypeScript classes and Jest, nothing else.

---

## Running the tests

```bash
npm install
npm test
```

```text
Test Suites: 4 passed, 4 total
Tests:       41 passed, 41 total
Snapshots:   0 total
Time:        1.001 s
Ran all test suites.
```

```bash
npm run test:cov        # coverage report -> ./coverage   (100% statements and branches)
npx jest -t "Use Case 3" # a single scenario by name
npm run lint            # eslint, type-checked rules
npx tsc --noEmit        # typecheck (strict)
npm run demo            # narrated walkthrough of the same behaviour, printed
```

There is nothing else to install and nothing to boot: `npm test` is the whole story, and `npm run demo`
([below](#watching-it-run)) is that story read aloud.

| Suite | Tests | What it covers |
| --- | ---: | --- |
| `pager.service.spec.ts` | 5 | The five scenarios the exercise specifies, one `describe` each |
| `pager.service.edge-cases.spec.ts` | 17 | Last-level escalation, stale and replayed timeouts, repeated events, concurrency, misconfiguration |
| `incident.spec.ts` | 13 | The aggregate's state machine and its invariants |
| `escalation-policy.spec.ts` | 6 | Level lookup on an out-of-order policy with gaps |

---

## Watching it run

The tests assert; they do not narrate. `npm run demo` runs the same domain with console adapters behind
`NotificationPort` and `TimerPort`, printing every notification, every timer and the resulting incident state
against a simulated clock:

```bash
npm run demo
```

```text
── Use case 1 — an alert reaches a healthy service
[10:00] alert-1 "database connection failed" arrives for checkout-api
        notify → EMAIL dev-oncall@acme.io — "database connection failed"
        timer  → fires in 15m, tagged level 1 v1
        incident 114620b5 status=ACTIVE level=1 v1
        checkout-api is UNHEALTHY

── Use case 2 — nobody acknowledges, the timeout escalates
[10:15] the level-1 timeout fires
        notify → SMS   +5511900000001 — "database connection failed"
        timer  → fires in 15m, tagged level 2 v2
        incident 114620b5 status=ACTIVE level=2 v2
        checkout-api is UNHEALTHY

── Use case 3 — a target acknowledges, escalation stops
[10:20] the team lead acknowledges alert-1
        incident 114620b5 status=ACKNOWLEDGED level=2 v3 ack=team-lead
        checkout-api is UNHEALTHY
[10:35] the level-2 timeout fires anyway (tagged v2)
        ignored: the incident is ACKNOWLEDGED and has moved on a version — stale
        incident 114620b5 status=ACKNOWLEDGED level=2 v3 ack=team-lead
        checkout-api is UNHEALTHY
```

It walks the five scenarios and then the two that are easiest to argue about and hardest to picture: a timeout
at the last level, which notifies nobody and schedules nothing, and two alerts racing for the same service,
which really are dispatched concurrently and really do collide on the uniqueness constraint —

```text
── Edge case — two alerts racing for the same service
[11:42] alert-4 and alert-5 arrive at the same instant
        notify → EMAIL dev-oncall@acme.io — "node 1 down"
        timer  → fires in 15m, tagged level 1 v1
        both saw no open incident and both tried to insert; the unique index let
        exactly one through, and the loser was swallowed on purpose
        notifications sent by the race: 1
        incident 8cc499b0 status=ACTIVE level=1 v1
        checkout-api is UNHEALTHY
```

`src/demo.ts` is a reading aid, not a test: it asserts nothing and is excluded from coverage. The two console
adapters in it are the only adapters in the repository, and they exist to show where a Twilio or an SQS one
would attach — the domain is untouched by either. The policy it uses runs **1 → 2 → 4**, declared out of
order, because levels are ordered by `order` and gaps are legal.

---

## Design

```text
src/domain/        entities, ports, errors — plain TypeScript, no framework, no outward imports
src/application/   PagerService (the single use-case orchestrator) + in-memory fakes for tests
                   infrastructure/ and presentation/ are deliberately absent
```

Dependencies point one way only: application → domain. The domain imports nothing from outside itself, which
is what lets the whole model be exercised with plain objects.

### Incident is the aggregate root

Everything interesting is a transition on one aggregate:

```text
                  alert
                    │
                    ▼
  ┌────────────► ACTIVE ──────── acknowledge ──────► ACKNOWLEDGED
  │                │                                      │
  │            timeout at                                 │
  └─── level n ────┤                                      │
    (escalate)     │                                      │
                   └──── healthy ──► RESOLVED ◄─── healthy ┘
```

`Incident` owns these transitions rather than exposing its fields to the service: `escalateTo`, `acknowledge`,
`resolve`, guarded by `isActive` / `isResolved` / `matchesTimeout`. Every transition increments `version`.

### Service health is derived, not stored

There is no `MonitoredService` entity and no service-status column. A service is **unhealthy exactly while it
has an open incident**, which is a single query: `incidentRepository.findOpenByServiceId`.

Storing the status separately would create a second source of truth that can drift from the incident table,
and keeping the two in step would need a transaction around every transition for no gain. The exercise talks
about a service "becoming Unhealthy"; that is an observation about the incident, not a fact to persist.

**Open means `ACTIVE` or `ACKNOWLEDGED`.** Acknowledged is not resolved — a human has taken the page but the
service is still down. Two consequences fall out of that, and both are tested:

- an alert arriving while an incident is merely acknowledged must not open a second one;
- a healthy event must still close an incident that was already acknowledged.

### `version` does double duty

`AcknowledgementTimeout` carries `incidentId`, `alertId`, `level` and `version` — the state the incident was
in when the timer was set. `Incident.matchesTimeout` accepts it only if the incident is *still* `ACTIVE` at
*that* level and *that* version. Since every transition bumps the version, this one predicate handles:

- **acknowledgement and healthy events**, which cancel a pending escalation without anyone cancelling the
  external timer — the timer still fires, and the incident simply no longer recognises it;
- **at-least-once delivery**, where the same timeout is delivered twice and the second copy is stale;
- **optimistic locking**, since the same field is the write token the database compares on update.

Not cancelling timers is deliberate. Cancellation is a second distributed operation that can fail on its own,
and a timer that fires into a state that no longer matches is harmless. Rejecting on arrival is strictly
simpler than keeping an external scheduler in sync.

### Escalation policies

An `EscalationPolicy` holds `PolicyLevel`s addressed by their `order`, never by array position, and the orders
need not be contiguous — `getLevel`, `getNextLevel` and `hasNextLevel` all sort. At the last level a timeout
notifies nobody and schedules nothing; the incident stays `ACTIVE`, waiting for a human.

A `Target` is a discriminated union rather than a class hierarchy:

```ts
type Target =
  | { id: string; type: 'EMAIL'; email: string }
  | { id: string; type: 'SMS'; phoneNumber: string };
```

The domain never inspects `type`. It hands whole targets to `NotificationPort` and lets the adapter dispatch,
so adding a third channel (push, Slack) touches the union and one adapter, and no business logic at all.

---

## Ports

All four live in `src/domain/ports/`. **None of them has an implementation in this repository** beyond the
in-memory fakes used by the tests, which is what the exercise asks for.

| Port | Responsibility | Would be backed by |
| --- | --- | --- |
| `IncidentRepository` | Load and persist incidents | PostgreSQL |
| `EscalationPolicyRepository` | Read a service's policy | EP Service / PostgreSQL |
| `NotificationPort` | Deliver a message to one target | SES, SNS, Twilio |
| `TimerPort` | Schedule an acknowledgement timeout | SQS delay queue, EventBridge Scheduler |

`PagerService` is a plain class taking the four as constructor arguments. It has no decorators and no
framework annotations, so a Nest module, a Lambda handler or a bare script can all construct it identically.

---

## Concurrency: two alerts at the same time

The exercise calls this out, and answers it: only one notification should be sent.

The guard at the top of `receiveAlert` — "is there already an open incident?" — is **not** sufficient on its
own, and it is worth being precise about why. Two alerts arriving together both run that query before either
one writes, both see nothing, and both proceed. No amount of application-level checking fixes this; the
serialisation point has to be the write.

So the repository rejects the second insert with `DuplicateOpenIncidentError`, and `receiveAlert` treats
losing that race as a normal outcome — it returns silently, because the winner has already started the one
notification cycle this service gets. Notifications and the timer are only sent *after* the insert succeeds,
so the loser sends nothing.

In production that rejection is a database constraint (below). In the tests, `FakeIncidentRepository` plays
the same role, and the check and the insert are deliberately kept in one synchronous step — an `await`
between them reopens the exact interleaving the constraint exists to close. The concurrency test was verified
to fail without the constraint, so it is not asserting a coincidence.

---

## What I expect from the database

Persistence is out of scope, but the model above is only correct if the store provides these guarantees.

**1. At most one open incident per service.** A partial unique index:

```sql
CREATE UNIQUE INDEX one_open_incident_per_service
    ON incidents (service_id)
 WHERE status <> 'RESOLVED';
```

This is the single most important guarantee. It is what makes BR-07 and BR-11 hold under concurrency instead
of by luck, and it is why the pager can be scaled horizontally: correctness does not depend on two alerts for
the same service landing on the same instance.

**2. Optimistic locking on `version`.** Every update is `... WHERE id = ? AND version = ?`, bumping the
version. A stale writer affects zero rows and is dropped. This prevents the transition races — an escalation
and an acknowledgement committing on top of each other, or two timeouts escalating twice.

**3. Read-committed isolation is enough.** Given (1) and (2), no phantom or write-skew anomaly is reachable;
nothing here needs serialisable.

**4. Atomic state change and outbound effects.** The notification and the timer must not be lost once the
incident is written, and must not be sent if it is not. Writing them to an outbox table in the same
transaction and having a relay publish them gives that, at the cost of at-least-once delivery — which the
domain already tolerates, since duplicate deliveries of a timeout or a healthy event are ignored by design.

**5. Alert idempotency.** `alert_id` unique, so a redelivered alert cannot open a second cycle.

The timer store is deliberately *not* the database: `TimerPort` is backed by an external scheduler, and
nothing ever cancels a scheduled timeout (see `version`, above).

---

## Test strategy

- **The five required scenarios are the spec of record** (`pager.service.spec.ts`), one `describe` per
  scenario, written in Given/When/Then. They were the starting point and were not edited afterwards.
- **Fakes, not mocks.** `src/application/fakes/` holds in-memory doubles that *record* what happened —
  notifications sent, timers scheduled — so assertions are about observable behaviour, not about which methods
  were called on a mock. Tests survive refactors of `PagerService` that keep its behaviour.
- **Entities are tested directly too.** `PagerService` guards every call, so the aggregate's invariants
  (escalating a resolved incident, acknowledging twice) are unreachable from the service. They are pinned in
  `incident.spec.ts` instead of left to rot.
- **Every idempotent path is exercised twice.** Timers and queues deliver at least once; a handler that is not
  idempotent is a production bug, so replays are tested, not assumed.
- **Coverage is 100%** of statements and branches, but it is a floor, not the goal — the edge-case suite exists
  because the five scenarios leave real questions open, not to move a number.

---

## Business rules

| | |
| --- | --- |
| BR-01 | An alert for a healthy service creates an incident |
| BR-02 | A service is unhealthy exactly while it has an open incident (derived) |
| BR-03 | The first policy level is notified immediately |
| BR-04 | Each level activation schedules a 15-minute acknowledgement timeout |
| BR-05 | A valid acknowledgement stops all future escalation |
| BR-06 | A healthy event resolves the open incident, acknowledged or not |
| BR-07 | An alert for a service that already has an open incident triggers no new cycle |
| BR-08 | A timeout at the last level notifies nobody and schedules nothing |
| BR-09 | A timeout for an incident that has moved on is ignored |
| BR-10 | Levels are escalated in their configured order |
| BR-11 | Concurrent alerts produce exactly one notification cycle |

---

## Assumptions

The exercise says to assume and move on where something is unspecified. These are the calls I made:

- **A service has an escalation policy.** An alert for a service without one throws rather than being
  swallowed — it is a configuration error, and silently dropping a page is worse than failing loudly.
- **Acknowledgement identifies a target by id**, not by which channel the reply arrived on. Any target of any
  level may acknowledge, not only one that was notified.
- **A second acknowledgement is a no-op**, and the first acknowledger is kept.
- **`alertId` identifies a notification cycle.** An incident is looked up by it, so alerts are not reused
  across cycles.
- **Escalation stops at the last level.** The exercise says "and so on…" without saying what follows the last
  level; repeating it forever would page people indefinitely, so the incident simply stays open.
- **Only the lost race is swallowed.** Any other persistence failure propagates so the caller can retry;
  swallowing it would drop the page.
- **Notification failures are the adapter's problem.** Retry and dead-lettering belong there, not in the
  domain.
