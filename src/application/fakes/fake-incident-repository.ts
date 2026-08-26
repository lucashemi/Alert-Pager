import { Incident } from '../../domain/entities/incident';
import { DuplicateOpenIncidentError } from '../../domain/errors/duplicate-open-incident.error';
import { IncidentRepository } from '../../domain/ports/incident-repository';

// Every method returns a promise because the port is async, but none of them awaits
// anything: the store is a plain array. Returning `Promise.resolve(...)` rather than
// marking the methods `async` keeps that explicit — and, in `save`, keeps the
// duplicate check and the insert inside one synchronous step.
export class FakeIncidentRepository implements IncidentRepository {
  private readonly incidents: Incident[] = [];

  findById(incidentId: string): Promise<Incident | null> {
    return Promise.resolve(
      this.incidents.find((incident) => incident.id === incidentId) ?? null,
    );
  }

  findByAlertId(alertId: string): Promise<Incident | null> {
    return Promise.resolve(
      this.incidents.find((incident) => incident.alertId === alertId) ?? null,
    );
  }

  findOpenByServiceId(serviceId: string): Promise<Incident | null> {
    return Promise.resolve(this.openIncidentFor(serviceId));
  }

  // Upsert by id: an update must not create a second row, the same way the real
  // adapter would write the existing aggregate back instead of inserting.
  //
  // Inserts are rejected when the service already has an open incident. That is this
  // fake standing in for the partial unique index the README asks the database for —
  // without it, two alerts racing for the same service would both insert and the
  // "only one notification cycle" rule (BR-11) would hold only by luck of scheduling.
  save(incident: Incident): Promise<void> {
    const index = this.incidents.findIndex((item) => item.id === incident.id);

    if (index !== -1) {
      this.incidents[index] = incident;
      return Promise.resolve();
    }

    // The check and the insert must not be separated by an `await`: yielding here
    // would let a racing caller pass the same check before this one inserts, which
    // is precisely the interleaving the constraint exists to prevent.
    if (!incident.isResolved() && this.openIncidentFor(incident.serviceId)) {
      return Promise.reject(new DuplicateOpenIncidentError(incident.serviceId));
    }

    this.incidents.push(incident);

    return Promise.resolve();
  }

  getAll(): Incident[] {
    return [...this.incidents];
  }

  private openIncidentFor(serviceId: string): Incident | null {
    return (
      this.incidents.find(
        (incident) =>
          incident.serviceId === serviceId && !incident.isResolved(),
      ) ?? null
    );
  }
}
