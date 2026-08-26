// The service status enum is used to define the status of a service.
//
// Healthy means that the service is currently healthy and does not have any incidents.
// Unhealthy means that the service is currently unhealthy and has at least one active incident.

export enum ServiceStatus {
  HEALTHY = 'HEALTHY',
  UNHEALTHY = 'UNHEALTHY',
}
