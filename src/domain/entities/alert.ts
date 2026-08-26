// The alert class is used to define an alert that is created when a service is unhealthy.

export class Alert {
  constructor(
    public readonly id: string,
    public readonly serviceId: string,
    public readonly message: string,
  ) {}
}
