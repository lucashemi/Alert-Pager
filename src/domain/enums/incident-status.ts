// The incident status enum is used to define the status of an incident.
//
// Active means that the incident is currently active and needs to be resolved.
// Acknowledged means that the incident has been acknowledged by a user and is being worked on.
// Resolved means that the incident has been resolved and no further action is needed.

export enum IncidentStatus {
  ACTIVE = 'ACTIVE',
  ACKNOWLEDGED = 'ACKNOWLEDGED',
  RESOLVED = 'RESOLVED',
}
