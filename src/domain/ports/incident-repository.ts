// The incident repository is used to store and retrieve incidents.

import { Incident } from '../entities/incident';

export interface IncidentRepository {
  findById(incidentId: string): Promise<Incident | null>;

  findByAlertId(alertId: string): Promise<Incident | null>;

  // An "open" incident is one that is not RESOLVED — ACTIVE or ACKNOWLEDGED.
  // A service is UNHEALTHY exactly while it has one, which is why no service status
  // is stored anywhere: it is derived from this query.
  findOpenByServiceId(serviceId: string): Promise<Incident | null>;

  // Persists a new incident or updates an existing one, keyed by `incident.id`.
  //
  // Two guarantees are expected from an adapter:
  //  - inserting a second open incident for the same service must fail
  //    (DuplicateOpenIncidentError) — enforced by a partial unique index;
  //  - updating must be conditional on `incident.version` (optimistic locking),
  //    so two concurrent transitions cannot both succeed.
  save(incident: Incident): Promise<void>;
}
