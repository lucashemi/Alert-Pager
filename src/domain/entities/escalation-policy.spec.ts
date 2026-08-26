// Levels are addressed by their `order`, never by their position in the array. Every case
// here uses a policy whose array order deliberately disagrees with its level order.

import { EscalationPolicy } from './escalation-policy';
import { PolicyLevel } from './policy-level';
import { Target } from './target';

describe('EscalationPolicy', () => {
  const target = (id: string): Target => ({
    id,
    type: 'EMAIL',
    email: `${id}@example.com`,
  });

  const levelOne = new PolicyLevel(1, [target('target-1')]);
  const levelFive = new PolicyLevel(5, [target('target-5')]);
  const levelNine = new PolicyLevel(9, [target('target-9')]);

  // Declared out of order, and with gaps: nothing may depend on 1..n being contiguous.
  const policy = new EscalationPolicy('service-1', [
    levelFive,
    levelNine,
    levelOne,
  ]);

  describe('getLevel', () => {
    it('finds a level by its order, not by its array position', () => {
      expect(policy.getLevel(1)).toBe(levelOne);
      expect(policy.getLevel(5)).toBe(levelFive);
      expect(policy.getLevel(9)).toBe(levelNine);
    });

    it('returns undefined for a level the policy does not define', () => {
      expect(policy.getLevel(2)).toBeUndefined();
    });
  });

  describe('hasNextLevel', () => {
    it('is true while a higher level exists', () => {
      expect(policy.hasNextLevel(1)).toBe(true);
      expect(policy.hasNextLevel(5)).toBe(true);
    });

    it('is false at the last level', () => {
      expect(policy.hasNextLevel(9)).toBe(false);
    });
  });

  describe('getNextLevel', () => {
    it('returns the lowest level above the current one, skipping gaps', () => {
      expect(policy.getNextLevel(1)).toBe(levelFive);
      expect(policy.getNextLevel(5)).toBe(levelNine);
    });

    it('returns undefined at the last level, which is what stops escalation', () => {
      expect(policy.getNextLevel(9)).toBeUndefined();
    });
  });
});
