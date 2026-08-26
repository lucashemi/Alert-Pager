// The escalation policy repository is used to retrieve the escalation policy for a service.

import { EscalationPolicy } from '../entities/escalation-policy';

export interface EscalationPolicyRepository {
  findByServiceId(serviceId: string): Promise<EscalationPolicy | null>;
}
