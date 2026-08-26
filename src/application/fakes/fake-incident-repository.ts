import { Incident } from '../../domain/entities/incident';
import { IncidentStatus } from '../../domain/enums/incident-status';
import { IncidentRepository } from '../../domain/ports/incident-repository';

export class FakeIncidentRepository implements IncidentRepository {
  private readonly incidents: Incident[] = [];

  async findActiveByServiceId(serviceId: string): Promise<Incident | null> {
    return (
      this.incidents.find(
        (incident) =>
          incident.serviceId === serviceId &&
          incident.status === IncidentStatus.ACTIVE,
      ) ?? null
    );
  }

  async save(incident: Incident): Promise<void> {
    this.incidents.push(incident);
  }

  getAll(): Incident[] {
    return [...this.incidents];
  }
}
