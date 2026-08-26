// The escalation policy class is used to define the escalation policy for a service.
// It contains the service ID and the levels of the policy.
// Each level contains the order and the targets to be notified.

import { PolicyLevel } from './policy-level';

export class EscalationPolicy {
  constructor(
    public readonly serviceId: string,
    public readonly levels: PolicyLevel[],
  ) {}

  getLevel(level: number): PolicyLevel | undefined {
    return this.levels.find((item) => item.order === level);
  }

  hasNextLevel(currentLevel: number): boolean {
    return this.levels.some((item) => item.order > currentLevel);
  }

  getNextLevel(currentLevel: number): PolicyLevel | undefined {
    return this.levels
      .filter((item) => item.order > currentLevel)
      .sort((a, b) => a.order - b.order)[0];
  }
}
