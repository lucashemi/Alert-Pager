import { Alert } from '../../domain/entities/alert';
import { EscalationPolicy } from '../../domain/entities/escalation-policy';
import { PolicyLevel } from '../../domain/entities/policy-level';
import { AcknowledgementTimeout } from '../../domain/entities/acknowledgement-timeout';
import { IncidentStatus } from '../../domain/enums/incident-status';

import { PagerService } from './pager.service';

import { FakeIncidentRepository } from '../fakes/fake-incident-repository';
import { FakeEscalationPolicyRepository } from '../fakes/fake-escalation-policy-repository';
import { FakeNotificationPort } from '../fakes/fake-notification-port';
import { FakeTimerPort } from '../fakes/fake-timer-port';

describe('PagerService', () => {
  let pagerService: PagerService;

  let incidentRepository: FakeIncidentRepository;
  let policyRepository: FakeEscalationPolicyRepository;
  let notificationPort: FakeNotificationPort;
  let timerPort: FakeTimerPort;

  const serviceId = 'service-1';

  const level1 = new PolicyLevel(1, [
    {
      id: 'target-1',
      type: 'EMAIL',
      email: 'john@example.com',
    },
  ]);

  const level2 = new PolicyLevel(2, [
    {
      id: 'target-2',
      type: 'SMS',
      phoneNumber: '+5511999999999',
    },
  ]);

  const policy = new EscalationPolicy(serviceId, [level1, level2]);

  beforeEach(() => {
    incidentRepository = new FakeIncidentRepository();
    policyRepository = new FakeEscalationPolicyRepository();
    notificationPort = new FakeNotificationPort();
    timerPort = new FakeTimerPort();

    policyRepository.setPolicy(policy);

    pagerService = new PagerService(
      incidentRepository,
      policyRepository,
      notificationPort,
      timerPort,
    );
  });

  describe('Use Case 1: Alert received by a healthy service', () => {
    it('should mark the service as unhealthy, notify level 1 and schedule a 15-minute timeout', async () => {
      // Given
      const alert = new Alert(
        'alert-1',
        serviceId,
        'Database connection failed',
      );

      // When
      await pagerService.receiveAlert(alert);

      // Then
      const incidents = incidentRepository.getAll();

      expect(incidents).toHaveLength(1);

      expect(incidents[0].serviceId).toBe(serviceId);
      expect(incidents[0].alertId).toBe(alert.id);
      expect(incidents[0].status).toBe(IncidentStatus.ACTIVE);
      expect(incidents[0].currentLevel).toBe(1);

      expect(notificationPort.notifications).toHaveLength(1);

      expect(notificationPort.notifications[0].target).toEqual(
        level1.targets[0],
      );

      expect(timerPort.timers).toHaveLength(1);

      expect(timerPort.timers[0].delayMs).toBe(15 * 60 * 1000);
    });
  });

  describe('Use Case 2: Acknowledgement timeout escalates to the next level', () => {
    it('should notify the next level and schedule another 15-minute timeout', async () => {
      // Given
      const alert = new Alert(
        'alert-1',
        serviceId,
        'Database connection failed',
      );

      await pagerService.receiveAlert(alert);

      const incident = incidentRepository.getAll()[0];

      const timeout = new AcknowledgementTimeout(
        incident.id,
        incident.alertId,
        incident.currentLevel,
        incident.version,
      );

      // When
      await pagerService.acknowledgementTimeout(timeout);

      // Then
      expect(notificationPort.notifications).toHaveLength(2);

      expect(notificationPort.notifications[1].target).toEqual(
        level2.targets[0],
      );

      expect(timerPort.timers).toHaveLength(2);

      expect(timerPort.timers[1].delayMs).toBe(15 * 60 * 1000);

      expect(incidentRepository.getAll()[0].currentLevel).toBe(2);
    });
  });

  describe('Use Case 3: Acknowledgement stops escalation', () => {
    it('should acknowledge the incident and ignore a later timeout', async () => {
      // Given
      const alert = new Alert(
        'alert-1',
        serviceId,
        'Database connection failed',
      );

      await pagerService.receiveAlert(alert);

      const incident = incidentRepository.getAll()[0];

      // When
      await pagerService.acknowledgeAlert(alert.id, 'target-1');

      const timeout = new AcknowledgementTimeout(
        incident.id,
        incident.alertId,
        incident.currentLevel,
        incident.version,
      );

      await pagerService.acknowledgementTimeout(timeout);

      // Then
      expect(incidentRepository.getAll()[0].status).toBe(
        IncidentStatus.ACKNOWLEDGED,
      );

      expect(notificationPort.notifications).toHaveLength(1);

      expect(timerPort.timers).toHaveLength(1);
    });
  });

  describe('Use Case 4: Alert received while service is unhealthy', () => {
    it('should not notify any target or schedule another timeout', async () => {
      // Given
      const firstAlert = new Alert(
        'alert-1',
        serviceId,
        'Database connection failed',
      );

      const secondAlert = new Alert(
        'alert-2',
        serviceId,
        'Database connection failed again',
      );

      await pagerService.receiveAlert(firstAlert);

      // When
      await pagerService.receiveAlert(secondAlert);

      // Then
      expect(incidentRepository.getAll()).toHaveLength(1);

      expect(notificationPort.notifications).toHaveLength(1);

      expect(timerPort.timers).toHaveLength(1);
    });
  });

  describe('Use Case 5: Healthy event stops escalation', () => {
    it('should resolve the incident and ignore a later timeout', async () => {
      // Given
      const alert = new Alert(
        'alert-1',
        serviceId,
        'Database connection failed',
      );

      await pagerService.receiveAlert(alert);

      const incident = incidentRepository.getAll()[0];

      // When
      await pagerService.serviceHealthy(serviceId);

      const timeout = new AcknowledgementTimeout(
        incident.id,
        incident.alertId,
        incident.currentLevel,
        incident.version,
      );

      await pagerService.acknowledgementTimeout(timeout);

      // Then
      expect(incidentRepository.getAll()[0].status).toBe(
        IncidentStatus.RESOLVED,
      );

      expect(notificationPort.notifications).toHaveLength(1);

      expect(timerPort.timers).toHaveLength(1);
    });
  });
});
