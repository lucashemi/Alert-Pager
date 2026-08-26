// The incident repository is used to store and retrieve incidents.

import { Incident } from '../entities/incident';

export interface IncidentRepository {
  findActiveByServiceId(serviceId: string): Promise<Incident | null>;

  save(incident: Incident): Promise<void>;
}
