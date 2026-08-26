// The PolicyLevel class is used to define the escalation policy levels. 1 is the first level (less important), 2 is the second level, etc.

import { Target } from './target';

export class PolicyLevel {
  constructor(
    public readonly order: number,
    public readonly targets: Target[],
  ) {}
}
