import { Alert } from '../../domain/entities/alert';
import { AcknowledgementTimeout } from '../../domain/entities/acknowledgement-timeout';
import { Incident } from '../../domain/entities/incident';
import { IncidentStatus } from '../../domain/enums/incident-status';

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
    const activeIncident = await this.incidentRepository.findActiveByServiceId(
      alert.serviceId,
    );

    if (activeIncident) {
      return;
    }

    const policy = await this.escalationPolicyRepository.findByServiceId(
      alert.serviceId,
    );

    if (!policy) {
      throw new Error(
        `Escalation policy not found for service ${alert.serviceId}`,
      );
    }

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

    await this.incidentRepository.save(incident);

    for (const target of firstLevel.targets) {
      await this.notificationPort.send(target, alert.message);
    }

    const timeout = new AcknowledgementTimeout(
      incident.id,
      incident.alertId,
      incident.currentLevel,
      incident.version,
    );

    await this.timerPort.schedule(timeout, 15 * 60 * 1000);
  }

  async acknowledgementTimeout(timeout: AcknowledgementTimeout): Promise<void> {
    // TODO: implement this
  }

  async serviceHealthy(serviceId: string): Promise<void> {
    // TODO: implement this
  }

  async acknowledgeAlert(alertId: string, target: string): Promise<void> {
    // TODO: implement this
  }
}
