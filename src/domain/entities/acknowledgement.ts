// The acknowledgement class is used to define an acknowledgement that is created when an alert is acknowledged.
// It is created only by `Incident.acknowledge`, which owns the clock — hence no default
// timestamp here: the aggregate decides what "now" means, so tests can control it.

export class Acknowledgement {
  constructor(
    public readonly alertId: string,
    public readonly targetId: string,
    public readonly acknowledgedAt: Date,
  ) {}
}
