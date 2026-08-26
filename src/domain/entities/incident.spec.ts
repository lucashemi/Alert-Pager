// Incident is the aggregate root, so its transitions are tested directly rather than only
// through PagerService. The service guards every call, which means these invariants are
// unreachable from outside — that is exactly why they are worth pinning down here.

import { Incident } from './incident';
import { AcknowledgementTimeout } from './acknowledgement-timeout';
import { IncidentStatus } from '../enums/incident-status';

describe('Incident', () => {
  const incidentId = 'incident-1';
  const alertId = 'alert-1';

  const activeIncident = (): Incident =>
    new Incident(
      incidentId,
      alertId,
      'service-1',
      'Database connection failed',
      1,
      IncidentStatus.ACTIVE,
    );

  it('starts active, at the given level, at version 1 and unacknowledged', () => {
    const incident = activeIncident();

    expect(incident.isActive()).toBe(true);
    expect(incident.isResolved()).toBe(false);
    expect(incident.currentLevel).toBe(1);
    expect(incident.version).toBe(1);
    expect(incident.acknowledgement).toBeNull();
  });

  describe('escalateTo', () => {
    it('moves to the given level and bumps the version', () => {
      const incident = activeIncident();

      incident.escalateTo(2);

      expect(incident.currentLevel).toBe(2);
      expect(incident.version).toBe(2);
      expect(incident.isActive()).toBe(true);
    });

    it('refuses to escalate an incident that is no longer active', () => {
      const acknowledged = activeIncident();
      acknowledged.acknowledge('target-1');

      expect(() => acknowledged.escalateTo(2)).toThrow(
        `Cannot escalate incident ${incidentId} in status ${IncidentStatus.ACKNOWLEDGED}`,
      );

      const resolved = activeIncident();
      resolved.resolve();

      expect(() => resolved.escalateTo(2)).toThrow(
        `Cannot escalate incident ${incidentId} in status ${IncidentStatus.RESOLVED}`,
      );
    });
  });

  describe('acknowledge', () => {
    it('records who acknowledged it and when, and bumps the version', () => {
      const incident = activeIncident();
      const acknowledgedAt = new Date('2026-01-01T10:00:00.000Z');

      incident.acknowledge('target-1', acknowledgedAt);

      expect(incident.status).toBe(IncidentStatus.ACKNOWLEDGED);
      expect(incident.isActive()).toBe(false);
      expect(incident.version).toBe(2);
      expect(incident.acknowledgement).toEqual({
        alertId,
        targetId: 'target-1',
        acknowledgedAt,
      });
    });

    it('refuses a second acknowledgement', () => {
      const incident = activeIncident();
      incident.acknowledge('target-1');

      expect(() => incident.acknowledge('target-2')).toThrow(
        `Cannot acknowledge incident ${incidentId} in status ${IncidentStatus.ACKNOWLEDGED}`,
      );
    });
  });

  describe('resolve', () => {
    it('resolves an active incident', () => {
      const incident = activeIncident();

      incident.resolve();

      expect(incident.status).toBe(IncidentStatus.RESOLVED);
      expect(incident.isResolved()).toBe(true);
      expect(incident.version).toBe(2);
    });

    // Acknowledged means someone took the page, not that the service recovered.
    it('resolves an acknowledged incident', () => {
      const incident = activeIncident();
      incident.acknowledge('target-1');

      incident.resolve();

      expect(incident.status).toBe(IncidentStatus.RESOLVED);
      expect(incident.version).toBe(3);
    });

    it('refuses to resolve twice', () => {
      const incident = activeIncident();
      incident.resolve();

      expect(() => incident.resolve()).toThrow(
        `Incident ${incidentId} is already resolved`,
      );
    });
  });

  describe('matchesTimeout', () => {
    const timeoutFor = (incident: Incident): AcknowledgementTimeout =>
      new AcknowledgementTimeout(
        incident.id,
        incident.alertId,
        incident.currentLevel,
        incident.version,
      );

    it('accepts the timeout scheduled for its current level and version', () => {
      const incident = activeIncident();

      expect(incident.matchesTimeout(timeoutFor(incident))).toBe(true);
    });

    it('rejects a timeout for another incident', () => {
      const incident = activeIncident();

      expect(
        incident.matchesTimeout(
          new AcknowledgementTimeout('other-incident', alertId, 1, 1),
        ),
      ).toBe(false);
    });

    it('rejects a timeout from a level the incident has left', () => {
      const incident = activeIncident();
      const staleTimeout = timeoutFor(incident);

      incident.escalateTo(2);

      expect(incident.matchesTimeout(staleTimeout)).toBe(false);
    });

    it('rejects a timeout whose version is behind', () => {
      const incident = activeIncident();

      expect(
        incident.matchesTimeout(
          new AcknowledgementTimeout(incidentId, alertId, 1, 99),
        ),
      ).toBe(false);
    });

    // This is what makes an acknowledgement or a healthy event cancel a pending
    // escalation without anyone cancelling the external timer.
    it('rejects every timeout once the incident is no longer active', () => {
      const acknowledged = activeIncident();
      const timeoutBeforeAck = timeoutFor(acknowledged);
      acknowledged.acknowledge('target-1');

      expect(acknowledged.matchesTimeout(timeoutBeforeAck)).toBe(false);

      const resolved = activeIncident();
      const timeoutBeforeResolve = timeoutFor(resolved);
      resolved.resolve();

      expect(resolved.matchesTimeout(timeoutBeforeResolve)).toBe(false);
    });
  });
});
