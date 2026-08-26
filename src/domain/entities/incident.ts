// The incident class is used to define an incident that is created when an alert is triggered.
import { IncidentStatus } from '../enums/incident-status';

export class Incident {
  constructor(
    public readonly id: string,
    public readonly alertId: string,
    public readonly serviceId: string,
    public readonly message: string,
    public currentLevel: number,
    public status: IncidentStatus,
    public version: number = 1,
  ) {}
}
