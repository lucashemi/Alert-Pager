// The five scenarios the exercise specifies live in `pager.service.spec.ts`, which is the
// spec of record. This file covers the edges those five leave open: last-level escalation,
// replayed and stale timeouts, repeated events, and the concurrency rule (BR-11).
//
// Every event handler here is exercised twice where it matters, because timers and message
// queues deliver at least once — a handler that is not idempotent is a production bug.

import { Alert } from '../../domain/entities/alert';
import { AcknowledgementTimeout } from '../../domain/entities/acknowledgement-timeout';
import { EscalationPolicy } from '../../domain/entities/escalation-policy';
import { Incident } from '../../domain/entities/incident';
import { PolicyLevel } from '../../domain/entities/policy-level';
import { Target } from '../../domain/entities/target';
import { IncidentStatus } from '../../domain/enums/incident-status';
import { ACKNOWLEDGEMENT_TIMEOUT_MS } from '../../domain/constants';

import { PagerService } from './pager.service';

import { FakeEscalationPolicyRepository } from '../fakes/fake-escalation-policy-repository';
import { FakeIncidentRepository } from '../fakes/fake-incident-repository';
import { FakeNotificationPort } from '../fakes/fake-notification-port';
import { FakeTimerPort } from '../fakes/fake-timer-port';

describe('PagerService — edge cases', () => {
  let pagerService: PagerService;

  let incidentRepository: FakeIncidentRepository;
  let policyRepository: FakeEscalationPolicyRepository;
  let notificationPort: FakeNotificationPort;
  let timerPort: FakeTimerPort;

  const serviceId = 'service-1';
  const message = 'Database connection failed';

  const firstTarget: Target = {
    id: 'target-1',
    type: 'EMAIL',
    email: 'john@example.com',
  };

  const secondTarget: Target = {
    id: 'target-2',
    type: 'SMS',
    phoneNumber: '+5511999999999',
  };

  const thirdTarget: Target = {
    id: 'target-3',
    type: 'EMAIL',
    email: 'ana@example.com',
  };

  const twoLevelPolicy = new EscalationPolicy(serviceId, [
    new PolicyLevel(1, [firstTarget]),
    new PolicyLevel(2, [secondTarget]),
  ]);

  beforeEach(() => {
    incidentRepository = new FakeIncidentRepository();
    policyRepository = new FakeEscalationPolicyRepository();
    notificationPort = new FakeNotificationPort();
    timerPort = new FakeTimerPort();

    policyRepository.setPolicy(twoLevelPolicy);

    pagerService = new PagerService(
      incidentRepository,
      policyRepository,
      notificationPort,
      timerPort,
    );
  });

  const raiseAlert = (alertId = 'alert-1'): Promise<void> =>
    pagerService.receiveAlert(new Alert(alertId, serviceId, message));

  const currentIncident = (): Incident => incidentRepository.getAll()[0];

  // The timeout the pager would have scheduled for the incident's current level.
  const pendingTimeout = (incident: Incident): AcknowledgementTimeout =>
    new AcknowledgementTimeout(
      incident.id,
      incident.alertId,
      incident.currentLevel,
      incident.version,
    );

  const notifiedTargets = (): Target[] =>
    notificationPort.notifications.map((notification) => notification.target);

  describe('Escalation limits (BR-08)', () => {
    it('notifies nobody and schedules nothing when the timeout fires at the last level', async () => {
      await raiseAlert();
      await pagerService.acknowledgementTimeout(
        pendingTimeout(currentIncident()),
      );

      const versionAtLastLevel = currentIncident().version;

      expect(currentIncident().currentLevel).toBe(2);

      // When — the last level goes unacknowledged too
      await pagerService.acknowledgementTimeout(
        pendingTimeout(currentIncident()),
      );

      // Then — the incident stays where it is, waiting for a human
      expect(notificationPort.notifications).toHaveLength(2);
      expect(timerPort.timers).toHaveLength(2);
      expect(currentIncident().currentLevel).toBe(2);
      expect(currentIncident().status).toBe(IncidentStatus.ACTIVE);
      expect(currentIncident().version).toBe(versionAtLastLevel);
    });

    it('walks the levels in their configured order, not their array order', async () => {
      policyRepository.setPolicy(
        new EscalationPolicy(serviceId, [
          new PolicyLevel(3, [thirdTarget]),
          new PolicyLevel(1, [firstTarget]),
          new PolicyLevel(2, [secondTarget]),
        ]),
      );

      await raiseAlert();
      await pagerService.acknowledgementTimeout(
        pendingTimeout(currentIncident()),
      );
      await pagerService.acknowledgementTimeout(
        pendingTimeout(currentIncident()),
      );

      expect(notifiedTargets()).toEqual([
        firstTarget,
        secondTarget,
        thirdTarget,
      ]);
      expect(currentIncident().currentLevel).toBe(3);

      expect(timerPort.timers).toHaveLength(3);
      expect(
        timerPort.timers.every(
          (timer) => timer.delayMs === ACKNOWLEDGEMENT_TIMEOUT_MS,
        ),
      ).toBe(true);

      // Each timeout carries the level and version it was scheduled for, which is what
      // lets a later delivery be recognised as stale.
      expect(timerPort.timers.map((timer) => timer.timeout.level)).toEqual([
        1, 2, 3,
      ]);
    });
  });

  describe('Stale and replayed timeouts (BR-09)', () => {
    it('ignores a timeout for a level the incident has already left', async () => {
      await raiseAlert();

      const firstLevelTimeout = pendingTimeout(currentIncident());

      await pagerService.acknowledgementTimeout(firstLevelTimeout);

      // When — the same timeout is delivered a second time
      await pagerService.acknowledgementTimeout(firstLevelTimeout);

      // Then — it escalated once, not twice
      expect(notificationPort.notifications).toHaveLength(2);
      expect(timerPort.timers).toHaveLength(2);
      expect(currentIncident().currentLevel).toBe(2);
    });

    it('ignores a timeout whose version no longer matches the incident', async () => {
      await raiseAlert();

      const incident = currentIncident();

      const staleTimeout = new AcknowledgementTimeout(
        incident.id,
        incident.alertId,
        incident.currentLevel,
        incident.version + 1,
      );

      await pagerService.acknowledgementTimeout(staleTimeout);

      expect(notificationPort.notifications).toHaveLength(1);
      expect(timerPort.timers).toHaveLength(1);
      expect(currentIncident().currentLevel).toBe(1);
    });

    it('ignores a timeout for an incident that does not exist', async () => {
      const orphanTimeout = new AcknowledgementTimeout(
        'incident-that-was-purged',
        'alert-1',
        1,
        1,
      );

      await expect(
        pagerService.acknowledgementTimeout(orphanTimeout),
      ).resolves.toBeUndefined();

      expect(incidentRepository.getAll()).toHaveLength(0);
      expect(notificationPort.notifications).toHaveLength(0);
      expect(timerPort.timers).toHaveLength(0);
    });
  });

  describe('Repeated acknowledgements and healthy events', () => {
    it('keeps the first acknowledgement when a second one arrives', async () => {
      await raiseAlert();
      await pagerService.acknowledgeAlert('alert-1', 'target-1');

      const versionAfterFirstAck = currentIncident().version;

      await pagerService.acknowledgeAlert('alert-1', 'target-2');

      expect(currentIncident().status).toBe(IncidentStatus.ACKNOWLEDGED);
      expect(currentIncident().acknowledgement?.targetId).toBe('target-1');
      expect(currentIncident().version).toBe(versionAfterFirstAck);
    });

    it('ignores an acknowledgement that arrives after the incident was resolved', async () => {
      await raiseAlert();
      await pagerService.serviceHealthy(serviceId);

      await pagerService.acknowledgeAlert('alert-1', 'target-1');

      expect(currentIncident().status).toBe(IncidentStatus.RESOLVED);
      expect(currentIncident().acknowledgement).toBeNull();
    });

    it('ignores an acknowledgement for an alert it never saw', async () => {
      await raiseAlert();

      await pagerService.acknowledgeAlert(
        'alert-from-another-service',
        'target-1',
      );

      expect(currentIncident().status).toBe(IncidentStatus.ACTIVE);
    });

    it('does nothing when a healthy event arrives for a service with no open incident', async () => {
      await pagerService.serviceHealthy(serviceId);

      expect(incidentRepository.getAll()).toHaveLength(0);
      expect(notificationPort.notifications).toHaveLength(0);
      expect(timerPort.timers).toHaveLength(0);
    });

    it('is idempotent when the same healthy event is delivered twice', async () => {
      await raiseAlert();
      await pagerService.serviceHealthy(serviceId);

      const versionAfterResolution = currentIncident().version;

      await pagerService.serviceHealthy(serviceId);

      expect(currentIncident().status).toBe(IncidentStatus.RESOLVED);
      expect(currentIncident().version).toBe(versionAfterResolution);
    });

    // Acknowledged is not resolved: a human took the page, fixed the service, and the
    // console then reports it healthy. That healthy event still has to close the incident.
    it('resolves an acknowledged incident when the service reports healthy', async () => {
      await raiseAlert();
      await pagerService.acknowledgeAlert('alert-1', 'target-1');

      await pagerService.serviceHealthy(serviceId);

      expect(currentIncident().status).toBe(IncidentStatus.RESOLVED);
    });
  });

  describe('Incident lifecycle per service (BR-07, BR-11)', () => {
    it('does not open a second incident while the current one is merely acknowledged', async () => {
      await raiseAlert('alert-1');
      await pagerService.acknowledgeAlert('alert-1', 'target-1');

      await raiseAlert('alert-2');

      expect(incidentRepository.getAll()).toHaveLength(1);
      expect(notificationPort.notifications).toHaveLength(1);
      expect(timerPort.timers).toHaveLength(1);
    });

    it('opens a fresh incident at level 1 once the service has recovered', async () => {
      await raiseAlert('alert-1');
      await pagerService.serviceHealthy(serviceId);

      await raiseAlert('alert-2');

      const incidents = incidentRepository.getAll();

      expect(incidents).toHaveLength(2);
      expect(incidents[0].status).toBe(IncidentStatus.RESOLVED);
      expect(incidents[1].status).toBe(IncidentStatus.ACTIVE);
      expect(incidents[1].alertId).toBe('alert-2');
      expect(incidents[1].currentLevel).toBe(1);

      expect(notifiedTargets()).toEqual([firstTarget, firstTarget]);
      expect(timerPort.timers).toHaveLength(2);
    });

    // Both calls read "no open incident" before either writes, so the guard in
    // `receiveAlert` cannot settle this on its own — the repository has to reject the
    // second insert. In production that rejection is a partial unique index on
    // incidents(service_id) WHERE status <> 'RESOLVED'; here the fake plays that role.
    it('opens a single incident when two alerts for the same service race', async () => {
      await Promise.all([
        pagerService.receiveAlert(new Alert('alert-1', serviceId, message)),
        pagerService.receiveAlert(new Alert('alert-2', serviceId, 'And again')),
      ]);

      expect(incidentRepository.getAll()).toHaveLength(1);
      expect(notificationPort.notifications).toHaveLength(1);
      expect(timerPort.timers).toHaveLength(1);
    });
  });

  describe('Misconfiguration and failure propagation', () => {
    it('rejects an alert for a service that has no escalation policy', async () => {
      await expect(
        pagerService.receiveAlert(
          new Alert('alert-1', 'service-without-policy', message),
        ),
      ).rejects.toThrow(
        'Escalation policy not found for service service-without-policy',
      );

      expect(incidentRepository.getAll()).toHaveLength(0);
      expect(notificationPort.notifications).toHaveLength(0);
      expect(timerPort.timers).toHaveLength(0);
    });

    it('rejects an alert whose policy defines no first level', async () => {
      policyRepository.setPolicy(
        new EscalationPolicy(serviceId, [new PolicyLevel(2, [secondTarget])]),
      );

      await expect(raiseAlert()).rejects.toThrow(
        `Escalation policy has no first level for service ${serviceId}`,
      );

      expect(notificationPort.notifications).toHaveLength(0);
    });

    // Only the lost-race error is swallowed. Any other persistence failure has to
    // surface, so the caller retries — silently dropping it would drop the page.
    it('propagates a persistence failure that is not a lost race', async () => {
      const failure = new Error('connection pool exhausted');

      jest.spyOn(incidentRepository, 'save').mockRejectedValueOnce(failure);

      await expect(raiseAlert()).rejects.toThrow(failure);

      expect(notificationPort.notifications).toHaveLength(0);
      expect(timerPort.timers).toHaveLength(0);
    });
  });
});
