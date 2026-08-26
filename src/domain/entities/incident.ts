// The incident class is used to define an incident that is created when an alert is triggered.
// It is the aggregate root: service health is derived from the existence of an active incident,
// and every state transition bumps `version`, which doubles as the optimistic-locking token.
import { IncidentStatus } from '../enums/incident-status';
import { Acknowledgement } from './acknowledgement';
import { AcknowledgementTimeout } from './acknowledgement-timeout';

export class Incident {
  constructor(
    public readonly id: string,
    public readonly alertId: string,
    public readonly serviceId: string,
    public readonly message: string,
    public currentLevel: number,
    public status: IncidentStatus,
    public version: number = 1,
    public acknowledgement: Acknowledgement | null = null,
  ) {}

  isActive(): boolean {
    return this.status === IncidentStatus.ACTIVE;
  }

  isResolved(): boolean {
    return this.status === IncidentStatus.RESOLVED;
  }

  // A timeout is only actionable while the incident is still active at the exact
  // level and version that scheduled it. Anything else is stale (BR-09): escalation,
  // acknowledgement and resolution all bump the version, which is how those events
  // cancel a pending escalation without ever cancelling the external timer.
  matchesTimeout(timeout: AcknowledgementTimeout): boolean {
    return (
      this.isActive() &&
      this.id === timeout.incidentId &&
      this.currentLevel === timeout.level &&
      this.version === timeout.version
    );
  }

  escalateTo(level: number): void {
    if (!this.isActive()) {
      throw new Error(
        `Cannot escalate incident ${this.id} in status ${this.status}`,
      );
    }

    this.currentLevel = level;
    this.version += 1;
  }

  acknowledge(targetId: string, acknowledgedAt: Date = new Date()): void {
    if (!this.isActive()) {
      throw new Error(
        `Cannot acknowledge incident ${this.id} in status ${this.status}`,
      );
    }

    this.status = IncidentStatus.ACKNOWLEDGED;
    this.acknowledgement = new Acknowledgement(
      this.alertId,
      targetId,
      acknowledgedAt,
    );
    this.version += 1;
  }

  // A healthy event resolves the incident whether or not a target acknowledged it first (BR-06).
  resolve(): void {
    if (this.isResolved()) {
      throw new Error(`Incident ${this.id} is already resolved`);
    }

    this.status = IncidentStatus.RESOLVED;
    this.version += 1;
  }
}
