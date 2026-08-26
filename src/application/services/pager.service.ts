import { Alert } from '../../domain/entities/alert';
import { AcknowledgementTimeout } from '../../domain/entities/acknowledgement-timeout';
import { Incident } from '../../domain/entities/incident';
import { PolicyLevel } from '../../domain/entities/policy-level';
import { IncidentStatus } from '../../domain/enums/incident-status';
import { DuplicateOpenIncidentError } from '../../domain/errors/duplicate-open-incident.error';
import { ACKNOWLEDGEMENT_TIMEOUT_MS } from '../../domain/constants';

import { EscalationPolicyRepository } from '../../domain/ports/escalation-policy-repository';
import { IncidentRepository } from '../../domain/ports/incident-repository';
import { NotificationPort } from '../../domain/ports/notification.port';
import { TimerPort } from '../../domain/ports/timer.port';

export class PagerService {
  constructor(
    private readonly incidentRepository: IncidentRepository,
    private readonly escalationPolicyRepository: EscalationPolicyRepository,
    private readonly notificationPort: NotificationPort,
    private readonly timerPort: TimerPort,
  ) {}

  async receiveAlert(alert: Alert): Promise<void> {
    const openIncident = await this.incidentRepository.findOpenByServiceId(
      alert.serviceId,
    );

    // The service is already unhealthy — acknowledged still counts, since someone is
    // on it and only a healthy event closes the incident. No second cycle (BR-07).
    if (openIncident) {
      return;
    }

    const policy = await this.getPolicy(alert.serviceId);

    const firstLevel = policy.getLevel(1);

    if (!firstLevel) {
      throw new Error(
        `Escalation policy has no first level for service ${alert.serviceId}`,
      );
    }

    const incident = new Incident(
      crypto.randomUUID(),
      alert.id,
      alert.serviceId,
      alert.message,
      firstLevel.order,
      IncidentStatus.ACTIVE,
    );

    try {
      await this.incidentRepository.save(incident);
    } catch (error) {
      // Another alert for this service won the race and opened the incident first.
      // Losing the insert is the expected outcome, not a failure: the winner has
      // already started the one notification cycle this service gets (BR-11).
      if (error instanceof DuplicateOpenIncidentError) {
        return;
      }

      throw error;
    }

    await this.notifyLevel(firstLevel, incident);
    await this.scheduleAcknowledgementTimeout(incident);
  }

  async acknowledgementTimeout(timeout: AcknowledgementTimeout): Promise<void> {
    const incident = await this.incidentRepository.findById(timeout.incidentId);

    // The incident was acknowledged, resolved or already escalated: the timer
    // still fired, but this timeout no longer describes the current state (BR-09).
    if (!incident || !incident.matchesTimeout(timeout)) {
      return;
    }

    const policy = await this.getPolicy(incident.serviceId);

    const nextLevel = policy.getNextLevel(incident.currentLevel);

    // Last level reached: nobody else to notify, nothing else to schedule (BR-08).
    if (!nextLevel) {
      return;
    }

    incident.escalateTo(nextLevel.order);

    await this.incidentRepository.save(incident);

    await this.notifyLevel(nextLevel, incident);
    await this.scheduleAcknowledgementTimeout(incident);
  }

  async serviceHealthy(serviceId: string): Promise<void> {
    const incident =
      await this.incidentRepository.findOpenByServiceId(serviceId);

    // Nothing open to close: either the service was never unhealthy, or this is a
    // duplicate delivery of a healthy event we already processed.
    if (!incident) {
      return;
    }

    incident.resolve();

    await this.incidentRepository.save(incident);
  }

  async acknowledgeAlert(alertId: string, targetId: string): Promise<void> {
    const incident = await this.incidentRepository.findByAlertId(alertId);

    // An acknowledgement that arrives after the incident was resolved, or a second
    // acknowledgement for the same incident, changes nothing.
    if (!incident || !incident.isActive()) {
      return;
    }

    incident.acknowledge(targetId);

    await this.incidentRepository.save(incident);
  }

  private async getPolicy(serviceId: string) {
    const policy =
      await this.escalationPolicyRepository.findByServiceId(serviceId);

    if (!policy) {
      throw new Error(`Escalation policy not found for service ${serviceId}`);
    }

    return policy;
  }

  private async notifyLevel(
    level: PolicyLevel,
    incident: Incident,
  ): Promise<void> {
    for (const target of level.targets) {
      await this.notificationPort.send(target, incident.message);
    }
  }

  private async scheduleAcknowledgementTimeout(
    incident: Incident,
  ): Promise<void> {
    const timeout = new AcknowledgementTimeout(
      incident.id,
      incident.alertId,
      incident.currentLevel,
      incident.version,
    );

    await this.timerPort.schedule(timeout, ACKNOWLEDGEMENT_TIMEOUT_MS);
  }
}
