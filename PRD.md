# PRD — Alert Pager / Alert Notification System

## 1. Overview

### 1.1 Purpose

The goal of this project is to design and implement the domain logic of an in-house alert notification system, referred to as the **Pager Service**.

The Pager Service receives alerts from monitored services, evaluates the corresponding Escalation Policy, notifies the appropriate targets, and escalates the alert when no acknowledgement is received within the configured timeout.

The original technical exercise specifically asks for the domain model, unit tests, and interfaces between the domain and external adapters. Actual adapters do not need to be implemented.

---

# 2. Problem Statement

We need an internal alert notification system capable of notifying engineers when a monitored service becomes unhealthy.

The system contains:

- A Web Console
- An Escalation Policy Service
- An Alerting Service
- A Pager Service
- A Mail Service
- An SMS Service
- A Timer Service
- Persistence

The Pager Service is responsible for the core business logic.

When a monitored service becomes unhealthy:

1. The service sends an Alert.
2. The Pager Service receives the Alert.
3. The service is marked as `UNHEALTHY`.
4. The first Escalation Policy level is notified.
5. A 15-minute acknowledgement timeout is scheduled.
6. If no acknowledgement is received, the Pager escalates to the next level.
7. If a target acknowledges the Alert, escalation stops.
8. If the service becomes healthy again, the incident is resolved and pending escalation must not produce additional notifications.

These behaviors are defined by the scenarios in the technical exercise.

---

# 3. Goals

## 3.1 Primary Goal

Implement a simple, testable, framework-independent domain model for the Pager Service.

## 3.2 Technical Goals

The solution should demonstrate:

- Strong domain modeling
- Clean separation of responsibilities
- Hexagonal Architecture / Ports and Adapters
- Dependency Inversion
- Unit testing
- Explicit business rules
- Idempotent event handling
- Concurrency awareness
- Extensibility
- Framework-independent domain logic

---

# 4. Scope

## 4.1 In Scope

The project will implement:

- Alert handling
- Incident lifecycle
- Monitored Service state
- Escalation Policies
- Escalation Levels
- Email Targets
- SMS Targets
- Acknowledgements
- Acknowledgement Timeouts
- Escalation logic
- Domain interfaces / ports
- Unit tests
- Concurrency considerations
- Persistence guarantees documentation

---

## 4.2 Out of Scope

The following components will not be implemented as part of the technical exercise:

- Real HTTP API
- Web Console
- Real database integration
- Real email delivery
- Real SMS delivery
- Real timer infrastructure
- AWS infrastructure
- Authentication
- Authorization
- Monitoring infrastructure
- Production deployment
- External service integrations

Instead, external dependencies will be represented by interfaces.

This follows the original requirement that adapters should be defined conceptually but not implemented.

---

# 5. Functional Requirements

## FR-01 — Receive Alert

The Pager Service must accept an Alert containing:

```typescript
interface Alert {
  id: string;
  serviceId: string;
  message: string;
}
```

When an Alert is received for a `HEALTHY` service:

- The service must become `UNHEALTHY`.
- A new Incident must be created.
- The corresponding Escalation Policy must be retrieved.
- All targets from the first policy level must be notified.
- A 15-minute acknowledgement timeout must be scheduled.

This corresponds to the first required use case.

---

# 6. FR-02 — Ignore Alerts for an Unhealthy Service

When a monitored service already has an active Incident:

- A new Alert must not trigger another notification cycle.
- A new acknowledgement timeout must not be created.
- The existing Incident must remain active.

This behavior is explicitly required by the technical exercise.

---

# 7. FR-03 — Escalate After Acknowledgement Timeout

When an acknowledgement timeout is received:

If:

- The Incident is still active.
- No acknowledgement has been received.
- Another escalation level exists.

Then:

1. The next level must become the current level.
2. All targets from that level must be notified.
3. A new 15-minute acknowledgement timeout must be scheduled.

This corresponds to the escalation scenario defined in the exercise.

---

# 8. FR-04 — Stop Escalation After Acknowledgement

When any target acknowledges an active Incident:

- The Incident must become `ACKNOWLEDGED`.
- No further notifications must be sent.
- No further escalation timeout must be scheduled.

If an old timeout arrives after the acknowledgement, it must be ignored.

This behavior is explicitly required by the exercise.

---

# 9. FR-05 — Service Healthy Event

When the Pager Service receives a Healthy event:

- The monitored service must become `HEALTHY`.
- The active Incident must be resolved.
- Pending escalation must become invalid.
- No further notifications must be sent.

If an old timeout arrives after the Healthy event, it must be ignored.

This behavior is defined by the corresponding use case scenario.

---

# 10. Domain Model

## 10.1 Monitored Service

Represents a service being monitored.

```typescript
class MonitoredService {
  id: ServiceId;
  status: ServiceStatus;
  activeIncident: Incident | null;
}
```

### Service Status

```typescript
enum ServiceStatus {
  HEALTHY = 'HEALTHY',
  UNHEALTHY = 'UNHEALTHY',
}
```

A service can have at most one active Incident.

---

# 11. Incident

The Incident represents an active alert situation for a monitored service.

```typescript
class Incident {
  id: string;
  alertId: string;
  serviceId: string;
  message: string;

  currentLevel: number;
  status: IncidentStatus;

  version: number;
}
```

### Incident Status

```typescript
enum IncidentStatus {
  ACTIVE = 'ACTIVE',
  ACKNOWLEDGED = 'ACKNOWLEDGED',
  RESOLVED = 'RESOLVED',
}
```

The Incident is the main aggregate responsible for representing the state of the alert lifecycle.

---

# 12. Alert

An Alert represents a failure notification received from a monitored service.

```typescript
interface Alert {
  id: string;
  serviceId: string;
  message: string;
}
```

The technical specification defines an Alert as containing the service identifier and alert message.

---

# 13. Escalation Policy

An Escalation Policy belongs to a monitored service and contains an ordered list of escalation levels.

```typescript
class EscalationPolicy {
  serviceId: string;
  levels: PolicyLevel[];
}
```

The original specification defines an Escalation Policy as referencing a Monitored Service and containing an ordered list of levels.

---

# 14. Policy Level

Each level contains a set of notification targets.

```typescript
class PolicyLevel {
  order: number;
  targets: Target[];
}
```

Example:

```text
Level 1
 ├── Alice — Email
 └── Bob — SMS

Level 2
 ├── Team Lead — Email
 └── Manager — SMS
```

Levels must always be processed in ascending order.

---

# 15. Targets

The system supports two target types.

## 15.1 Email Target

```typescript
class EmailTarget {
  id: string;
  type: 'EMAIL';
  email: string;
}
```

## 15.2 SMS Target

```typescript
class SmsTarget {
  id: string;
  type: 'SMS';
  phoneNumber: string;
}
```

These are the two target types defined by the original exercise.

---

# 16. Acknowledgement

An acknowledgement represents a target confirming that the Alert has been received.

```typescript
class Acknowledgement {
  alertId: string;
  targetId: string;
  acknowledgedAt: Date;
}
```

### Business Rule

A single valid target acknowledgement is sufficient to stop escalation.

The exercise does not explicitly define behavior when multiple targets acknowledge the same alert, so the implementation will treat the first valid acknowledgement as sufficient.

---

# 17. Acknowledgement Timeout

An acknowledgement timeout represents the expiration of the configured acknowledgement window.

```typescript
interface AcknowledgementTimeout {
  incidentId: string;
  alertId: string;
  level: number;
  version: number;
}
```

The timeout is configured to:

```text
15 minutes
```

The original specification explicitly states that the target must acknowledge the Alert within 15 minutes.

---

# 18. State Machine

The Incident lifecycle can be represented as:

```text
                    Alert
                      |
                      v
                +-----------+
                |  HEALTHY  |
                +-----------+
                      |
                      | Alert
                      v
                +-------------+
                |  UNHEALTHY |
                +-------------+
                      |
                      v
                Notify Level 1
                      |
                      v
               Schedule Timeout
                      |
             +--------+--------+
             |                 |
             v                 v
      Acknowledgement       Timeout
             |                 |
             v                 v
       ACKNOWLEDGED       Next Level?
                               |
                       +-------+-------+
                       |               |
                      Yes              No
                       |               |
                       v               v
                  Notify Level     Finish
                       |
                       v
                Schedule Timeout
```

A Healthy event can transition the service back to `HEALTHY` from an active Incident.

---

# 19. Business Rules

## BR-01 — First Alert

An Alert received for a healthy service creates a new Incident.

## BR-02 — Service State

The service becomes `UNHEALTHY` when an Incident is created.

## BR-03 — First Escalation Level

The first policy level must be notified immediately.

## BR-04 — Acknowledgement Timeout

Each active escalation level creates a 15-minute timeout.

## BR-05 — Acknowledgement

A valid acknowledgement stops all future escalation.

## BR-06 — Healthy Event

A Healthy event resolves the active Incident.

## BR-07 — Duplicate Alert

Alerts received while the service already has an active Incident must not trigger another notification cycle.

## BR-08 — Last Level

When the timeout occurs at the last escalation level:

- No additional level is notified.
- No additional timeout is scheduled.

## BR-09 — Stale Timeout

A timeout belonging to an acknowledged or resolved Incident must be ignored.

## BR-10 — Ordered Escalation

Escalation levels must always be processed according to their configured order.

## BR-11 — Single Notification Cycle

Concurrent Alerts must not result in multiple notification cycles for the same service.

The original exercise explicitly calls out this concurrency problem and states that, for the exercise, only one notification should be sent.

---

# 20. Architecture

## 20.1 Architectural Style

The project will use:

**Hexagonal Architecture (Ports and Adapters)**

The main objective is to keep the domain independent from infrastructure and framework concerns.

```text
                    External Systems
                          |
             +------------+------------+
             |                         |
        Alert Adapter             Console Adapter
             |                         |
             +------------+------------+
                          |
                    Application Layer
                          |
                    Domain Layer
                          |
             +------------+------------+
             |            |            |
        Notification    Timer       Persistence
             Port        Port          Port
             |            |            |
          Adapter       Adapter       Adapter
```

---

# 21. NestJS Architecture

NestJS will be used as the application framework, but the domain layer must not depend on NestJS.

### Preferred dependency direction

```text
NestJS
   |
   v
Application
   |
   v
Domain
```

The domain must not contain:

```typescript
@Injectable()
@Controller()
@Module()
@Inject()
```

The domain should contain plain TypeScript classes and interfaces.

This allows the domain to be tested without bootstrapping NestJS.

---

# 22. Project Structure

Recommended structure:

```text
src/
├── domain/
│   ├── entities/
│   │   ├── incident.ts
│   │   ├── monitored-service.ts
│   │   └── escalation-policy.ts
│   │
│   ├── value-objects/
│   │   ├── service-id.ts
│   │   ├── alert-id.ts
│   │   └── target.ts
│   │
│   ├── enums/
│   │   ├── service-status.ts
│   │   └── incident-status.ts
│   │
│   └── ports/
│       ├── incident-repository.ts
│       ├── escalation-policy-repository.ts
│       ├── notification.port.ts
│       └── timer.port.ts
│
├── application/
│   └── services/
│       └── pager.service.ts
│
├── infrastructure/
│   └── ...
│
├── presentation/
│   └── ...
│
└── app.module.ts
```

For the homework, the infrastructure and presentation layers can remain unimplemented.

---

# 23. Ports / Interfaces

## 23.1 Escalation Policy Repository

```typescript
interface EscalationPolicyRepository {
  findByServiceId(
    serviceId: string,
  ): Promise<EscalationPolicy | null>;
}
```

The Pager Service depends on this abstraction instead of a concrete database implementation.

---

# 24. Incident Repository

```typescript
interface IncidentRepository {
  findActiveByServiceId(
    serviceId: string,
  ): Promise<Incident | null>;

  save(
    incident: Incident,
  ): Promise<void>;
}
```

The actual persistence implementation is outside the scope of the exercise.

---

# 25. Notification Port

A generic notification abstraction is preferred:

```typescript
interface NotificationPort {
  send(
    target: Target,
    message: string,
  ): Promise<void>;
}
```

The infrastructure layer would later determine whether the target should be handled through email or SMS.

This keeps the domain independent from providers such as AWS SES or Twilio.

---

# 26. Timer Port

The domain must not use `setTimeout()` directly.

```typescript
interface TimerPort {
  schedule(
    timeout: AcknowledgementTimeout,
    delayMs: number,
  ): Promise<void>;
}
```

A future implementation could use:

- Redis
- BullMQ
- AWS SQS
- AWS EventBridge

The exercise itself does not require implementing the timer adapter.

---

# 27. Application Service

The application layer coordinates the use cases.

```typescript
class PagerService {
  constructor(
    private readonly policyRepository: EscalationPolicyRepository,
    private readonly incidentRepository: IncidentRepository,
    private readonly notificationPort: NotificationPort,
    private readonly timerPort: TimerPort,
  ) {}

  async receiveAlert(
    alert: Alert,
  ): Promise<void> {}

  async acknowledgeAlert(
    alertId: string,
    targetId: string,
  ): Promise<void> {}

  async serviceHealthy(
    serviceId: string,
  ): Promise<void> {}

  async acknowledgementTimeout(
    timeout: AcknowledgementTimeout,
  ): Promise<void> {}
}
```

---

# 28. Domain Events

An alternative implementation is to make the domain produce domain events instead of directly invoking external ports.

For example:

```typescript
type PagerEvent =
  | {
      type: 'TARGETS_TO_NOTIFY';
      incidentId: string;
      targets: Target[];
      message: string;
    }
  | {
      type: 'ACKNOWLEDGEMENT_TIMEOUT_REQUIRED';
      incidentId: string;
      level: number;
      delayMs: number;
    };
```

The flow becomes:

```text
Command
   |
   v
Domain
   |
   v
Domain Events
   |
   v
Application Layer
   |
   v
Ports
   |
   v
Adapters
```

This approach provides a clean separation between business decisions and side effects.

For the three-hour exercise, however, the implementation should remain simple and avoid introducing unnecessary infrastructure.

---

# 29. Concurrency Strategy

Concurrency is one of the most important architectural concerns in this system.

The original exercise explicitly asks candidates to consider the case where two Alerts arrive at the same time.

Without proper protection, the following could happen:

```text
Request A                    Request B

Find service                Find service
     |                           |
HEALTHY                      HEALTHY
     |                           |
Create incident             Create incident
     |                           |
Notify                       Notify
```

Result:

```text
2 incidents
2 notification cycles
```

This violates the requirement.

---

# 30. Persistence Guarantees

The production persistence layer should guarantee:

### 30.1 One Active Incident Per Service

There must be at most one active Incident for a given service.

A PostgreSQL implementation could enforce this with a unique constraint / partial unique index:

```sql
CREATE UNIQUE INDEX
unique_active_incident_per_service
ON incidents(service_id)
WHERE status = 'ACTIVE';
```

This provides a database-level guarantee rather than relying solely on application logic.

---

# 31. Optimistic Locking

Incidents should contain a version:

```typescript
version: number;
```

Updates can then use optimistic concurrency control.

Conceptually:

```sql
UPDATE incidents
SET
  status = ?,
  version = version + 1
WHERE
  id = ?
  AND version = ?;
```

If no row is updated, another process has already modified the Incident.

The application can then safely retry or ignore the operation according to the use case.

---

# 32. Idempotency

All incoming events should have unique identifiers.

For example:

```typescript
interface Alert {
  id: string;
  serviceId: string;
  message: string;
}
```

The persistence layer can enforce:

```text
UNIQUE(alert_id)
```

This prevents the same Alert from being processed multiple times.

---

# 33. Stale Timeout Protection

Consider:

```text
Alert
  |
Level 1
  |
Timer scheduled
  |
Acknowledgement
  |
Incident ACKNOWLEDGED
```

Then the previously scheduled timeout arrives.

The timeout must not cause escalation.

For this reason, the timeout should contain:

```text
incidentId
alertId
level
version
```

Before processing a timeout, the application verifies:

```text
Does the Incident exist?
        |
        v
Is it still ACTIVE?
        |
        v
Is it the same Alert?
        |
        v
Is the current level valid?
        |
        v
Is the version still valid?
        |
        v
      YES
        |
        v
    ESCALATE
```

Otherwise:

```text
IGNORE
```

---

# 34. Testing Strategy

The project will use **Jest** for unit testing.

Tests should focus on behavior rather than implementation details.

The preferred structure is:

```text
Given
When
Then
```

Example:

```typescript
describe('PagerService', () => {
  describe('when an alert is received', () => {
    it('should notify the first escalation level', async () => {
      // Given

      // When

      // Then
    });
  });
});
```

---

# 35. Test Doubles

The external dependencies should be replaced with fakes.

```typescript
class FakeNotificationPort
  implements NotificationPort {}

class FakeTimerPort
  implements TimerPort {}

class FakePolicyRepository
  implements EscalationPolicyRepository {}

class FakeIncidentRepository
  implements IncidentRepository {}
```

This allows the business logic to be tested without:

- a database
- Redis
- HTTP
- email provider
- SMS provider

---

# 36. Required Test Scenarios

## Test 01 — Alert Received by Healthy Service

### Given

A monitored service is `HEALTHY`.

### When

The Pager receives an Alert.

### Then

- The service becomes `UNHEALTHY`.
- An Incident is created.
- Level 1 targets are notified.
- A 15-minute timeout is scheduled.

This directly corresponds to the first scenario in the specification.

---

# 37. Test 02 — Alert Received by Unhealthy Service

### Given

A monitored service is already `UNHEALTHY`.

### When

The Pager receives another Alert.

### Then

- No target is notified.
- No new acknowledgement timeout is scheduled.



---

# 38. Test 03 — Escalation After Timeout

### Given

- The service is `UNHEALTHY`.
- The current level is level 1.
- No acknowledgement was received.
- A level 2 exists.

### When

The acknowledgement timeout occurs.

### Then

- Level 2 targets are notified.
- A new 15-minute timeout is scheduled.



---

# 39. Test 04 — Acknowledgement

### Given

An Incident is active.

### When

A target acknowledges the Alert.

### Then

- The Incident becomes `ACKNOWLEDGED`.
- No future notifications are sent.



---

# 40. Test 05 — Timeout After Acknowledgement

### Given

An Incident has already been acknowledged.

### When

The previously scheduled timeout is received.

### Then

- No notification is sent.
- No new timeout is scheduled.



---

# 41. Test 06 — Service Becomes Healthy

### Given

A service has an active Incident.

### When

A Healthy event is received.

### Then

- The service becomes `HEALTHY`.
- The Incident is resolved.
- No future escalation occurs.



---

# 42. Test 07 — Timeout After Healthy Event

### Given

A service has returned to `HEALTHY`.

### When

An old acknowledgement timeout is received.

### Then

- No target is notified.
- No new timeout is scheduled.



---

# 43. Test 08 — Last Escalation Level

### Given

The Incident is currently at the last policy level.

### When

The acknowledgement timeout occurs.

### Then

- No additional notification is sent.
- No additional timeout is scheduled.

---

# 44. Test 09 — Multiple Targets

### Given

Level 1 contains:

```text
Email Target
Email Target
SMS Target
```

### When

An Alert is received.

### Then

All three targets receive a notification.

---

# 45. Test 10 — Concurrent Alerts

Two Alerts should be processed concurrently:

```typescript
await Promise.all([
  pager.receiveAlert(alert1),
  pager.receiveAlert(alert2),
]);
```

Expected behavior:

```text
One active Incident
One notification cycle
```

The final atomicity guarantee should be enforced by persistence in a production implementation.

---

# 46. Technology Decisions

| Area | Decision |
|---|---|
| Language | TypeScript |
| Framework | NestJS |
| Testing | Jest |
| Architecture | Hexagonal / Ports & Adapters |
| Domain | Framework-independent |
| Future Database | PostgreSQL |
| Future Queue/Timer | Redis + BullMQ |
| Future Email | AWS SES |
| Future SMS | Twilio |
| Containerization | Docker |
| CI/CD | GitHub Actions |

Only the language, framework, tests, domain model and ports are necessary for the technical exercise.

---

# 47. Why NestJS?

NestJS is selected because:

- It has first-class TypeScript support.
- It provides dependency injection.
- It provides a clear modular architecture.
- It integrates naturally with testing tools.
- It is well suited for building the application and infrastructure layers.
- It allows the domain to remain independent from the framework.

The important architectural decision is that NestJS should be an implementation detail rather than a dependency of the domain.

---

# 48. Why PostgreSQL?

For a production implementation, PostgreSQL is preferred because the system requires strong consistency guarantees.

Relevant capabilities include:

- Transactions
- Unique constraints
- Partial indexes
- Row-level locking
- Optimistic concurrency control
- Durable persistence

The original exercise specifically asks candidates to explain what guarantees they expect from the database.

---

# 49. Why Redis / BullMQ?

The Timer Service should not depend on Node.js process memory.

Avoid:

```typescript
setTimeout(...)
```

as the production mechanism.

A process restart could otherwise cause scheduled timeouts to disappear.

A queue-based solution such as:

```text
BullMQ
   +
Redis
```

would provide durable and distributed scheduling.

---

# 50. Production Architecture

If this technical exercise were evolved into a production system, the architecture could become:

```text
                    Web Console
                         |
                     REST API
                         |
                      NestJS
                         |
                  Pager Application
                         |
          +--------------+--------------+
          |              |              |
      PostgreSQL       Redis         Event Bus
          |              |              |
          |           BullMQ             |
          |              |              |
          +--------------+--------------+
                         |
                 Notification Workers
                    /           \
                   /             \
                Email             SMS
                  |                |
               AWS SES           Twilio
```

This is not required for the homework, but it demonstrates how the domain model could evolve into a production architecture.

---

# 51. Architectural Decision Records

## ADR-001 — Framework-independent Domain

### Decision

The domain layer will not depend on NestJS.

### Rationale

This improves:

- Testability
- Maintainability
- Portability
- Separation of concerns

---

## ADR-002 — Hexagonal Architecture

### Decision

External dependencies will be accessed through ports.

### Rationale

The original exercise explicitly asks for interfaces between adapters and the domain while requiring adapters themselves not to be implemented.

---

## ADR-003 — One Active Incident Per Service

### Decision

A monitored service can have at most one active Incident.

### Rationale

This is consistent with the provided scenarios and prevents multiple simultaneous notification cycles for the same service.

---

## ADR-004 — Idempotent Event Processing

### Decision

Alerts and other externally generated events should have unique identifiers.

### Rationale

Distributed systems can deliver the same event more than once. Processing must therefore be idempotent.

---

## ADR-005 — Database-Level Concurrency Guarantees

### Decision

Production persistence must guarantee one active Incident per service and support concurrency control.

### Rationale

Application-level checks alone are insufficient when multiple instances process events concurrently.

---

## ADR-006 — External Timer

### Decision

Timeout scheduling will be delegated to an external timer/queue system in production.

### Rationale

The Pager Service must not depend on process-local timers.

---

# 52. Implementation Plan

The original exercise allocates approximately three hours for the implementation of the domain logic.

Therefore, implementation should be intentionally focused.

## Phase 1 — Domain Modeling

Implement:

```text
Target
PolicyLevel
EscalationPolicy
Alert
Incident
MonitoredService
Acknowledgement
AcknowledgementTimeout
```

---

## Phase 2 — Business Rules

Implement the four primary operations:

```text
receiveAlert()
acknowledgeAlert()
serviceHealthy()
acknowledgementTimeout()
```

---

## Phase 3 — Ports

Implement interfaces for:

```text
IncidentRepository
EscalationPolicyRepository
NotificationPort
TimerPort
```

---

## Phase 4 — Test Doubles

Implement in-memory fakes for the ports.

---

## Phase 5 — Unit Tests

Implement the required scenarios first.

Then add:

- Last-level behavior
- Stale timeout
- Duplicate events
- Multiple targets
- Concurrency behavior

---

# 53. Definition of Done

The project is considered complete when:

- [ ] The domain is independent of NestJS.
- [ ] Monitored Service is modeled.
- [ ] Incident is modeled.
- [ ] Alert is modeled.
- [ ] Escalation Policy is modeled.
- [ ] Policy Levels are modeled.
- [ ] Email Targets are modeled.
- [ ] SMS Targets are modeled.
- [ ] Acknowledgements are modeled.
- [ ] Acknowledgement Timeouts are modeled.
- [ ] The first level is notified when an Alert is received.
- [ ] Escalation occurs after 15 minutes without acknowledgement.
- [ ] Acknowledgement stops escalation.
- [ ] Healthy events resolve the Incident.
- [ ] Duplicate Alerts do not trigger another notification cycle.
- [ ] Stale timeouts are ignored.
- [ ] Last-level escalation is handled correctly.
- [ ] Ports/interfaces are defined.
- [ ] External adapters are not implemented.
- [ ] Unit tests cover all required scenarios.
- [ ] Concurrency behavior is documented.
- [ ] Database consistency guarantees are documented.
- [ ] README contains instructions for running the tests.

The original exercise specifically requires the README to explain how to run the unit tests.

---

# 54. Expected Final Architecture

The final homework implementation should conceptually look like:

```text
                         NestJS
                            |
                            v
                   Application Layer
                            |
                            v
                    +---------------+
                    | Pager Service |
                    +---------------+
                            |
                            v
                    +---------------+
                    | Domain Layer  |
                    +---------------+
                            |
              +-------------+-------------+
              |             |             |
              v             v             v
           Incident    Escalation      Service
                        Policy          State
              |
              v
            Ports
              |
       +------+------+------+
       |             |      |
   Persistence    Timer   Notification
       |             |      |
       v             v      v
   PostgreSQL      Queue   Email/SMS
```

The central principle is:

> **The business rules must not depend on infrastructure.**

The Pager Service should be completely testable using plain TypeScript and test doubles.

---

# 55. Presentation Considerations

The technical exercise includes a one-hour presentation and collective review. The presentation is expected to be in English, and the reviewers may ask about the domain model, testing strategy, AWS infrastructure and consistency issues.

The presentation should therefore focus on:

1. Why the domain was modeled this way.
2. How the Incident state machine works.
3. Why the domain does not depend on NestJS.
4. How Ports and Adapters isolate infrastructure.
5. How the acknowledgement timeout works.
6. How stale timeouts are handled.
7. How duplicate Alerts are handled.
8. How concurrent Alerts are handled.
9. What guarantees are expected from the database.
10. How the solution could evolve into a production AWS architecture.

The most important architectural discussion should be **consistency and concurrency**, because the original test explicitly identifies simultaneous Alerts as a potential problem and expects the candidate to address it.

---

# 56. Summary

The recommended solution is a small, focused NestJS/TypeScript project using Hexagonal Architecture.

The core should remain simple:

```text
Alert
  ↓
Pager Service
  ↓
Incident
  ↓
Escalation Policy
  ↓
Targets
  ↓
Notification
  ↓
15-minute Timeout
  ↓
Acknowledgement?
  ├── YES → Stop
  └── NO  → Escalate
```

The implementation should prioritize **correct domain behavior, testability, simplicity and concurrency awareness** rather than building unnecessary infrastructure.

This approach directly addresses the requirements of the technical exercise while providing a clear path toward a production-ready architecture.