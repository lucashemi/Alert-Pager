// Raised by an IncidentRepository when inserting a second open incident for a service
// that already has one. This is the domain's name for the database constraint described
// in the README: a partial unique index on incidents(service_id) WHERE status <> 'RESOLVED'.
//
// It is what makes BR-11 hold under concurrency: two alerts racing for the same service
// both see "no open incident", both try to insert, and exactly one insert survives.

export class DuplicateOpenIncidentError extends Error {
  constructor(public readonly serviceId: string) {
    super(`Service ${serviceId} already has an open incident`);
    this.name = 'DuplicateOpenIncidentError';
  }
}
