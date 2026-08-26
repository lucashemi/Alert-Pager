// A narrated walkthrough of the pager domain — not a test, and not part of the
// suite: nothing here asserts anything. It drives PagerService through the five
// use cases plus the last-level and concurrency edge cases, printing what every
// port sees at each step, so the behaviour the specs assert can also be watched.
//
//   npm run demo
//
// The two console adapters below are half the point: they implement
// NotificationPort and TimerPort the way a Twilio or an SQS adapter would, which
// is why the domain needs no change at all to run in front of an audience.

import { FakeEscalationPolicyRepository } from './application/fakes/fake-escalation-policy-repository';
import { FakeIncidentRepository } from './application/fakes/fake-incident-repository';
import { PagerService } from './application/services/pager.service';

import { ACKNOWLEDGEMENT_TIMEOUT_MS } from './domain/constants';
import { AcknowledgementTimeout } from './domain/entities/acknowledgement-timeout';
import { Alert } from './domain/entities/alert';
import { EscalationPolicy } from './domain/entities/escalation-policy';
import { PolicyLevel } from './domain/entities/policy-level';
import { Target } from './domain/entities/target';
import { NotificationPort } from './domain/ports/notification.port';
import { TimerPort } from './domain/ports/timer.port';

// Colour only when a terminal is watching, so piping to a file or a slide deck
// gives plain text.
const COLOUR = process.stdout.isTTY === true;

const BOLD = COLOUR ? '\x1b[1m' : '';
const DIM = COLOUR ? '\x1b[2m' : '';
const RESET = COLOUR ? '\x1b[0m' : '';

// Wall-clock is simulated: no timer really waits 15 minutes, the clock is moved
// forward by hand so the printed timeline reads the way a real one would.
let minutesSinceMidnight = 10 * 60;

function clock(): string {
  const hours = Math.floor(minutesSinceMidnight / 60) % 24;
  const minutes = minutesSinceMidnight % 60;

  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

function advance(minutes: number): void {
  minutesSinceMidnight += minutes;
}

function scene(title: string): void {
  console.log(`\n${BOLD}── ${title}${RESET}`);
}

// An input the outside world hands to the service.
function event(text: string): void {
  console.log(`${DIM}[${clock()}]${RESET} ${text}`);
}

// Something a port did, or a note about why nothing happened.
function detail(text: string): void {
  console.log(`        ${DIM}${text}${RESET}`);
}

// Aggregate state, read back from the repository.
function state(text: string): void {
  console.log(`        ${text}`);
}

function describeTarget(target: Target): string {
  return target.type === 'EMAIL'
    ? `EMAIL ${target.email}`
    : `SMS   ${target.phoneNumber}`;
}

class ConsoleNotificationPort implements NotificationPort {
  public sent = 0;

  send(target: Target, message: string): Promise<void> {
    this.sent += 1;
    detail(`notify → ${describeTarget(target)} — "${message}"`);

    return Promise.resolve();
  }
}

class ConsoleTimerPort implements TimerPort {
  private readonly scheduled: AcknowledgementTimeout[] = [];

  schedule(timeout: AcknowledgementTimeout, delayMs: number): Promise<void> {
    this.scheduled.push(timeout);
    detail(
      `timer  → fires in ${delayMs / 60_000}m, tagged level ${timeout.level} v${timeout.version}`,
    );

    return Promise.resolve();
  }

  // The timer is never cancelled — that is the whole design. Firing the last one
  // scheduled is the happy path; holding on to an older one is how the demo
  // replays a timeout the domain is supposed to ignore.
  mostRecent(): AcknowledgementTimeout {
    const timeout = this.scheduled.at(-1);

    if (!timeout) {
      throw new Error('no acknowledgement timeout has been scheduled yet');
    }

    return timeout;
  }
}

function reportState(
  incidentRepository: FakeIncidentRepository,
  serviceId: string,
): void {
  const incidents = incidentRepository
    .getAll()
    .filter((incident) => incident.serviceId === serviceId);

  // No service entity anywhere: health is derived from the open incident.
  const openIncident = incidents.find((incident) => !incident.isResolved());

  // The open one when there is one, the one just closed otherwise. Older
  // resolved incidents stay in the repository but are noise on screen.
  const incident = openIncident ?? incidents.at(-1);

  if (incident) {
    const acknowledgedBy = incident.acknowledgement
      ? ` ack=${incident.acknowledgement.targetId}`
      : '';

    state(
      `incident ${incident.id.slice(0, 8)} status=${incident.status} level=${incident.currentLevel} v${incident.version}${acknowledgedBy}`,
    );
  }

  state(`${serviceId} is ${openIncident ? 'UNHEALTHY' : 'HEALTHY'}`);
}

async function main(): Promise<void> {
  const serviceId = 'checkout-api';

  // Levels are ordered by `order`, not by array index, and need not be
  // contiguous — declared here out of order, with a gap, on purpose.
  const policy = new EscalationPolicy(serviceId, [
    new PolicyLevel(4, [
      { id: 'cto', type: 'EMAIL', email: 'cto@acme.io' },
      { id: 'director', type: 'SMS', phoneNumber: '+5511900000002' },
    ]),
    new PolicyLevel(1, [
      { id: 'dev-oncall', type: 'EMAIL', email: 'dev-oncall@acme.io' },
    ]),
    new PolicyLevel(2, [
      { id: 'team-lead', type: 'SMS', phoneNumber: '+5511900000001' },
    ]),
  ]);

  const incidentRepository = new FakeIncidentRepository();
  const policyRepository = new FakeEscalationPolicyRepository();
  const notificationPort = new ConsoleNotificationPort();
  const timerPort = new ConsoleTimerPort();

  policyRepository.setPolicy(policy);

  const pagerService = new PagerService(
    incidentRepository,
    policyRepository,
    notificationPort,
    timerPort,
  );

  console.log(`${BOLD}Alert pager — walkthrough${RESET}`);
  detail(`service: ${serviceId}`);
  detail('escalation policy: level 1 → level 2 → level 4 (gaps are allowed)');
  detail(`acknowledgement window: ${ACKNOWLEDGEMENT_TIMEOUT_MS / 60_000}m`);

  scene('Use case 1 — an alert reaches a healthy service');
  event(`alert-1 "database connection failed" arrives for ${serviceId}`);
  await pagerService.receiveAlert(
    new Alert('alert-1', serviceId, 'database connection failed'),
  );
  reportState(incidentRepository, serviceId);

  scene('Use case 2 — nobody acknowledges, the timeout escalates');
  advance(15);
  event('the level-1 timeout fires');
  await pagerService.acknowledgementTimeout(timerPort.mostRecent());
  reportState(incidentRepository, serviceId);

  scene('Use case 4 — another alert while the service is already unhealthy');
  advance(2);
  event(`alert-2 "checkout latency above 5s" arrives for ${serviceId}`);
  await pagerService.receiveAlert(
    new Alert('alert-2', serviceId, 'checkout latency above 5s'),
  );
  detail('nothing notified, nothing scheduled — one open incident per service');
  reportState(incidentRepository, serviceId);

  scene('Use case 3 — a target acknowledges, escalation stops');
  advance(3);
  // Captured before the acknowledgement: this timer is already in flight and
  // nobody can call it back.
  const timeoutInFlight = timerPort.mostRecent();
  event('the team lead acknowledges alert-1');
  await pagerService.acknowledgeAlert('alert-1', 'team-lead');
  reportState(incidentRepository, serviceId);

  advance(15);
  event(
    `the level-${timeoutInFlight.level} timeout fires anyway (tagged v${timeoutInFlight.version})`,
  );
  await pagerService.acknowledgementTimeout(timeoutInFlight);
  detail(
    'ignored: the incident is ACKNOWLEDGED and has moved on a version — stale',
  );
  reportState(incidentRepository, serviceId);

  scene('Use case 5 — the service reports healthy');
  advance(4);
  event(`${serviceId} reports healthy`);
  await pagerService.serviceHealthy(serviceId);
  detail('an acknowledged incident is still open, so this is what closes it');
  reportState(incidentRepository, serviceId);

  scene('Edge case — the last level has nowhere left to escalate');
  advance(10);
  event(`alert-3 "disk 98% full" arrives for ${serviceId}`);
  await pagerService.receiveAlert(
    new Alert('alert-3', serviceId, 'disk 98% full'),
  );

  advance(15);
  event('the level-1 timeout fires');
  await pagerService.acknowledgementTimeout(timerPort.mostRecent());

  advance(15);
  event('the level-2 timeout fires');
  await pagerService.acknowledgementTimeout(timerPort.mostRecent());
  reportState(incidentRepository, serviceId);

  advance(15);
  event('the level-4 timeout fires — level 4 is the last one');
  await pagerService.acknowledgementTimeout(timerPort.mostRecent());
  detail('nobody left to notify, no new timer scheduled');
  reportState(incidentRepository, serviceId);

  scene('Edge case — two alerts racing for the same service');
  advance(5);
  event(`${serviceId} reports healthy again`);
  await pagerService.serviceHealthy(serviceId);

  advance(3);
  const sentBeforeTheRace = notificationPort.sent;
  event('alert-4 and alert-5 arrive at the same instant');
  await Promise.all([
    pagerService.receiveAlert(new Alert('alert-4', serviceId, 'node 1 down')),
    pagerService.receiveAlert(new Alert('alert-5', serviceId, 'node 2 down')),
  ]);
  detail(
    'both saw no open incident and both tried to insert; the unique index let',
  );
  detail('exactly one through, and the loser was swallowed on purpose');
  state(
    `notifications sent by the race: ${notificationPort.sent - sentBeforeTheRace}`,
  );
  reportState(incidentRepository, serviceId);

  console.log(
    `\n${DIM}Same behaviour, asserted rather than printed: npm test${RESET}`,
  );
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
