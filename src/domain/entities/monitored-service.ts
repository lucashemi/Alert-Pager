// The monitored service class is used to define a service that is being monitored.

import { ServiceStatus } from '../enums/service-status';
import { Incident } from './incident';

export class MonitoredService {
  constructor(
    public readonly id: string,
    public status: ServiceStatus = ServiceStatus.HEALTHY,
    public activeIncident: Incident | null = null,
  ) {}

  markUnhealthy(incident: Incident): void {
    this.status = ServiceStatus.UNHEALTHY;
    this.activeIncident = incident;
  }

  markHealthy(): void {
    this.status = ServiceStatus.HEALTHY;
    this.activeIncident = null;
  }

  isHealthy(): boolean {
    return this.status === ServiceStatus.HEALTHY;
  }

  isUnhealthy(): boolean {
    return this.status === ServiceStatus.UNHEALTHY;
  }
}
