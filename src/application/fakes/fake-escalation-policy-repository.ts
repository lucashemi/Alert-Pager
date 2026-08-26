import { EscalationPolicy } from '../../domain/entities/escalation-policy';
import { EscalationPolicyRepository } from '../../domain/ports/escalation-policy-repository';

export class FakeEscalationPolicyRepository implements EscalationPolicyRepository {
  private policy: EscalationPolicy | null = null;

  setPolicy(policy: EscalationPolicy): void {
    this.policy = policy;
  }

  findByServiceId(serviceId: string): Promise<EscalationPolicy | null> {
    if (!this.policy || this.policy.serviceId !== serviceId) {
      return Promise.resolve(null);
    }

    return Promise.resolve(this.policy);
  }
}
