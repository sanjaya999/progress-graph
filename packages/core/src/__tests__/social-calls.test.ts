import { describe, expect, it } from 'vitest';
import { callLine, callTime, createCallController, createCallSession, tuneOpus, tuneVideo, videoStep } from '../social';
import type { CallBridge, CallConnection, CallEnd, CallPlatform, CallSession, CallSignal, CallStream, CallSummary, CallTrack, PeerTrust } from '../social';

// ---------------------------------------------------------------------------
// A clock, a network and a WebRTC in memory
// ---------------------------------------------------------------------------

async function settle() {
  for (let i = 0; i < 60; i++) await Promise.resolve();
}

function createClock() {
  let now = 1_000_000;
  let order = 0;
  let waiting: Array<{ at: number; order: number; task: () => void }> = [];
  return {
    now: () => now,
    schedule(delayMs: number, task: () => void) {
      const entry = { at: now + delayMs, order: order++, task };
      waiting.push(entry);
      return () => {
        waiting = waiting.filter((other) => other !== entry);
      };
    },
    async advance(ms: number) {
      const until = now + ms;
      await settle();
      for (;;) {
        const next = waiting.filter(({ at }) => at <= until).sort((a, b) => a.at - b.at || a.order - b.order)[0];
        if (!next) break;
        waiting = waiting.filter((other) => other !== next);
        now = next.at;
        next.task();
        await settle();
      }
      now = until;
      await settle();
    },
  };
}
type Clock = ReturnType<typeof createClock>;

const track = (id: string, kind: string): CallTrack => ({ id, kind, enabled: true });

let created = 0;

/** Strict where a real connection is: a step in the wrong state throws. */
class FakeConnection implements CallConnection {
  static all: FakeConnection[] = [];
  origin = String(++created);
  version = 0;
  connectionState = 'new';
  signalingState: 'stable' | 'have-local-offer' | 'have-remote-offer' | 'closed' = 'stable';
  localDescription: { type: string | null; sdp?: string } | null = null;
  /** The other connection this one agreed with. */
  remoteOrigin: string | null = null;
  hasCandidate = false;
  isDown = false;
  restarts = 0;
  /** Addresses it was given to try. */
  tried = 0;
  heard: CallTrack[] = [];
  stats: unknown[] = [];
  tracks: Array<CallTrack | null> = [];
  encodings: Array<Record<string, unknown>> = [];
  onnegotiationneeded: CallConnection['onnegotiationneeded'] = null;
  onicecandidate: CallConnection['onicecandidate'] = null;
  onconnectionstatechange: CallConnection['onconnectionstatechange'] = null;
  ontrack: CallConnection['ontrack'] = null;
  private isNeeded = false;
  private seen = new Set<string>();
  /** Kinds in the other side's last offer. */
  private offered = new Set<string>();

  constructor() {
    FakeConnection.all.push(this);
  }

  private need() {
    this.isNeeded = true;
    void Promise.resolve().then(() => {
      if (this.isNeeded && this.signalingState === 'stable') this.onnegotiationneeded?.();
    });
  }

  addTrack(added: CallTrack) {
    const index = this.tracks.push(added) - 1;
    this.encodings[index] = {};
    this.need();
    return {
      replaceTrack: async (next: CallTrack | null) => {
        this.tracks[index] = next;
      },
      getParameters: () => ({ encodings: [{ ...this.encodings[index] }] }),
      setParameters: async (parameters: { encodings?: object[] }) => {
        this.encodings[index] = { ...parameters.encodings?.[0] };
      },
    };
  }

  addTransceiver() {
    this.need();
  }

  private isCovered = (sent: CallTrack | null) => !sent || this.offered.has(sent.kind);

  private describe(type: string) {
    // An answer only speaks of what was offered.
    const sending = type === 'offer' ? this.tracks : this.tracks.filter(this.isCovered);
    const names = sending.map((sent) => (sent ? `${sent.kind}:${sent.id}` : '')).join(',');
    const sdp = `v=0\r\no=- ${this.origin} ${++this.version} IN IP4 127.0.0.1\r\na=rtpmap:111 opus/48000/2\r\na=x-tracks:${names}\r\n`;
    this.localDescription = { type, sdp };
  }

  async setLocalDescription(description?: { type: 'rollback'; sdp: string }) {
    await Promise.resolve();
    if (this.signalingState === 'closed') throw new Error('closed');
    if (description) {
      if (this.signalingState !== 'have-local-offer') throw new Error('nothing to roll back');
      this.signalingState = 'stable';
      return;
    }
    if (this.signalingState === 'have-remote-offer') {
      this.describe('answer');
      this.signalingState = 'stable';
      this.isNeeded &&= !this.tracks.every(this.isCovered);
      if (this.isNeeded) this.need();
    } else {
      this.isNeeded = false;
      this.describe('offer');
      this.signalingState = 'have-local-offer';
    }
    void this.gather();
    this.link();
  }

  /** A little after the description, which holds the candidates from then on. */
  private async gather() {
    for (let i = 0; i < 8; i++) await Promise.resolve();
    const { type, sdp } = this.localDescription!;
    this.localDescription = { type, sdp: `${sdp}a=candidate:from ${this.origin}\r\n` };
    this.onicecandidate?.({ candidate: { candidate: `from ${this.origin}`, sdpMid: '0', sdpMLineIndex: 0 } });
    this.onicecandidate?.({ candidate: null });
  }

  async setRemoteDescription({ type, sdp }: { type: 'offer' | 'answer'; sdp: string }) {
    await Promise.resolve();
    const expected = type === 'offer' ? 'stable' : 'have-local-offer';
    if (this.signalingState !== expected) throw new Error(`${type} while ${this.signalingState}`);
    const origin = /^o=- (\d+)/m.exec(sdp)![1];
    if (this.remoteOrigin && this.remoteOrigin !== origin) throw new Error('another connection');
    this.remoteOrigin = origin;
    this.signalingState = type === 'offer' ? 'have-remote-offer' : 'stable';
    if (sdp.includes(`a=candidate:from ${origin}`)) this.hasCandidate = true;
    if (type === 'offer') this.offered = new Set();
    for (const name of /^a=x-tracks:(.*)$/m.exec(sdp)![1].trim().split(',')) {
      if (type === 'offer') this.offered.add(name.split(':')[0]);
      if (!name || this.seen.has(name)) continue;
      this.seen.add(name);
      const [kind, id] = name.split(':');
      const got = track(id, kind);
      this.heard.push(got);
      this.ontrack?.({ track: got, streams: [{ id: `stream ${origin}` }] });
    }
    this.link();
  }

  async addIceCandidate({ candidate }: { candidate: string }) {
    this.tried++;
    await Promise.resolve();
    if (!this.remoteOrigin) throw new Error('no remote description');
    if (candidate !== `from ${this.remoteOrigin}`) throw new Error('unknown candidate');
    this.hasCandidate = true;
    this.link();
  }

  restartIce() {
    this.restarts++;
    this.isDown = false;
    this.need();
  }

  private link() {
    const other = FakeConnection.all.find(({ origin }) => origin === this.remoteOrigin);
    if (!other || other.remoteOrigin !== this.origin) return;
    if (!this.hasCandidate || !other.hasCandidate || this.isDown || other.isDown) return;
    if (this.signalingState !== 'stable' || other.signalingState !== 'stable') return;
    this.setState('connected');
    other.setState('connected');
  }

  setState(state: string) {
    if (this.connectionState === state || this.signalingState === 'closed') return;
    this.connectionState = state;
    this.onconnectionstatechange?.();
  }

  async getStats() {
    return this.stats;
  }

  close() {
    this.signalingState = 'closed';
    this.connectionState = 'closed';
  }
}

interface Person {
  userId: string;
  deviceId: string;
  session: CallSession;
  connections: FakeConnection[];
  open: Set<CallTrack>;
  ends: CallEnd[];
}

type Post = { from: string; to: string; signal: CallSignal };

/** One call, its server and the people in it. */
function createWorld(participants: string[], options: { isGroup?: boolean } = {}) {
  FakeConnection.all = [];
  const clock = createClock();
  const people = new Map<string, Person>();
  const posts: Post[] = [];
  /** When each device told the server it is still there. */
  const beats: Array<{ userId: string; at: number }> = [];
  let refusal: unknown = null;
  const trust = new Map<string, PeerTrust>();
  /** What the network does with a signal: the delays of every copy that arrives. */
  let route: (post: Post) => number[] = () => [20];
  const call: CallSummary = {
    id: 'call',
    conversationId: 'chat',
    startedBy: participants[0],
    video: true,
    status: 'active',
    startedAt: '',
    answeredAt: '',
    participants: participants.map((userId) => ({ userId, deviceId: `${userId}1` })),
  };
  const copy = (): CallSummary => ({ ...call, participants: [...call.participants] });
  const tell = () => people.forEach(({ session }) => session.update(copy()));

  function platform(connections: FakeConnection[], open: Set<CallTrack>): CallPlatform {
    const opened = (kind: string) => {
      const next = track(`${kind}${++created}`, kind);
      open.add(next);
      return next;
    };
    return {
      connect: () => {
        const next = new FakeConnection();
        connections.push(next);
        return next;
      },
      createStream: (): CallStream => ({ id: 'local' }),
      openMicrophone: async () => opened('audio'),
      openCamera: async () => opened('video'),
      closeTrack: (closed) => void open.delete(closed),
      schedule: clock.schedule,
      now: clock.now,
    };
  }

  async function enter(userId: string, deviceId = `${userId}1`) {
    const connections: FakeConnection[] = [];
    const open = new Set<CallTrack>();
    const ends: CallEnd[] = [];
    const devices = platform(connections, open);
    const session = createCallSession({
      ...devices,
      userId,
      deviceId,
      call: copy(),
      iceServers: [],
      microphone: await devices.openMicrophone(),
      camera: null,
      send: async (to, signal) => {
        const post = { from: userId, to: to.userId, signal };
        posts.push(post);
        for (const delay of route(post)) {
          clock.schedule(delay, () => {
            const target = people.get(to.userId);
            if (target?.deviceId === to.deviceId) target.session.receive({ userId, deviceId, callId: 'call' }, signal);
          });
        }
      },
      stillHere: async () => {
        beats.push({ userId, at: clock.now() });
        if (refusal) throw refusal;
        const mine = call.participants.find((person) => person.userId === userId);
        if (!mine || call.status === 'ended') return 'ended';
        return mine.deviceId === deviceId ? 'here' : 'moved';
      },
      reread: () => void Promise.resolve().then(() => session.update(copy())),
      trust: (person) => trust.get(person) ?? 'known',
      newest: new Map(),
      onChange: () => {},
      onEnd: (reason) => void ends.push(reason),
    });
    const person: Person = { userId, deviceId, session, connections, open, ends };
    people.set(userId, person);
    return person;
  }

  return {
    clock,
    posts,
    beats,
    refuse(error: unknown) {
      refusal = error;
    },
    trust,
    call,
    enter,
    tell,
    route(next: typeof route) {
      route = next;
    },
    async join(userId: string, deviceId = `${userId}1`) {
      call.participants = [...call.participants.filter((person) => person.userId !== userId), { userId, deviceId }];
      const person = await enter(userId, deviceId);
      tell();
      return person;
    },
    leave(userId: string) {
      call.participants = call.participants.filter((person) => person.userId !== userId);
      if (!options.isGroup || !call.participants.length) call.status = 'ended';
      people.get(userId)?.session.end('left');
      people.delete(userId);
      tell();
    },
  };
}

const links = (person: Person) => person.session.view().peers.map(({ link }) => link);
const live = (person: Person) => person.connections.filter(({ signalingState }) => signalingState !== 'closed');

async function pair() {
  const world = createWorld(['ana', 'bo']);
  const ana = await world.enter('ana');
  const bo = await world.enter('bo');
  await world.clock.advance(1_000);
  expect([links(ana), links(bo)]).toEqual([['connected'], ['connected']]);
  return { world, ana, bo };
}

// ---------------------------------------------------------------------------

describe('quality', () => {
  it('sends less to more people, and one step less from a hot phone', () => {
    expect(videoStep(2, false)).toMatchObject({ scale: 1, bitrate: 2_500_000, framerate: 30 });
    expect(videoStep(3, false).scale).toBe(1.5);
    expect([4, 5, 6].map((people) => videoStep(people, false).scale)).toEqual([2, 2, 2]);
    expect(videoStep(2, true).scale).toBe(1.5);
    expect(videoStep(6, true).scale).toBe(3);
  });

  it('asks for repair and silence in Opus without losing what is there', () => {
    const sdp = 'a=rtpmap:111 opus/48000/2\r\na=fmtp:111 minptime=10;useinbandfec=1\r\na=rtpmap:9 G722/8000\r\n';
    const tuned = tuneOpus(sdp);
    expect(tuned).toContain('a=fmtp:111 minptime=10;useinbandfec=1;usedtx=1;maxaveragebitrate=32000\r\n');
    expect(tuneOpus(tuned)).toBe(tuned);
    expect(tuneOpus('a=rtpmap:111 opus/48000/2\r\n')).toContain('\r\na=fmtp:111 minptime=10;');
    expect(tuneOpus('v=0\r\n')).toBe('v=0\r\n');
  });

  it('starts every kind of picture sharp, and leaves the rest alone', () => {
    const sdp =
      'a=rtpmap:111 opus/48000/2\r\na=fmtp:111 minptime=10\r\na=rtpmap:96 VP8/90000\r\na=rtpmap:97 rtx/90000\r\na=fmtp:97 apt=96\r\na=rtpmap:9 H264/90000\r\na=fmtp:9 profile-level-id=640c1f\r\n';
    const tuned = tuneVideo(sdp);
    expect(tuned).toBe(
      'a=rtpmap:111 opus/48000/2\r\na=fmtp:111 minptime=10\r\na=rtpmap:96 VP8/90000\r\na=fmtp:96 x-google-start-bitrate=1000\r\na=rtpmap:97 rtx/90000\r\na=fmtp:97 apt=96\r\na=rtpmap:9 H264/90000\r\na=fmtp:9 profile-level-id=640c1f;x-google-start-bitrate=1000\r\n',
    );
    expect(tuneVideo(tuned)).toBe(tuned);
    expect(tuneVideo('v=0\r\n')).toBe('v=0\r\n');
  });
});

describe('a call between two', () => {
  it('connects with one offer and one answer', async () => {
    const { world, ana, bo } = await pair();
    const descriptions = world.posts.flatMap(({ from, signal }) => (signal.type === 'description' ? [`${from} ${signal.description.type}`] : []));
    expect(descriptions).toEqual(['ana offer', 'bo answer']);
    expect(ana.session.view().peers[0]).toMatchObject({ userId: 'bo', audio: true, video: false });
    expect(live(bo)).toHaveLength(1);
  });

  it('settles when both turn the camera on at the same moment', async () => {
    const { world, ana, bo } = await pair();
    await Promise.all([ana.session.setVideo(true), bo.session.setVideo(true)]);
    await world.clock.advance(2_000);
    for (const person of [ana, bo]) {
      expect(links(person)).toEqual(['connected']);
      expect(person.session.view().peers[0].video).toBe(true);
      expect(live(person)[0].signalingState).toBe('stable');
      expect(person.connections).toHaveLength(1);
    }
  });

  it('survives signals that come twice and in any order', async () => {
    const world = createWorld(['ana', 'bo']);
    let count = 0;
    world.route(({ signal }) => {
      const slow = signal.type === 'description' ? 400 : 10;
      return [slow + (count++ % 3) * 30, slow + 500];
    });
    const ana = await world.enter('ana');
    const bo = await world.enter('bo');
    await world.clock.advance(4_000);
    await ana.session.setVideo(true);
    await world.clock.advance(4_000);
    expect([links(ana), links(bo)]).toEqual([['connected'], ['connected']]);
    expect(bo.session.view().peers[0].video).toBe(true);
  });

  it('repeats an offer that got lost', async () => {
    const world = createWorld(['ana', 'bo']);
    let isLost = true;
    world.route(() => (isLost ? [] : [20]));
    const ana = await world.enter('ana');
    await world.enter('bo');
    await world.clock.advance(1_000);
    isLost = false;
    await world.clock.advance(12_000);
    expect(links(ana)).toEqual(['connected']);
  });

  it('finds a new way when the connection drops', async () => {
    const { world, ana, bo } = await pair();
    for (const [connection] of [ana.connections, bo.connections]) {
      connection.isDown = true;
      connection.hasCandidate = false;
      connection.setState('disconnected');
    }
    expect(links(ana)).toEqual(['reconnecting']);
    await world.clock.advance(6_000);
    expect(ana.connections[0].restarts + bo.connections[0].restarts).toBeGreaterThan(0);
    expect([links(ana), links(bo)]).toEqual([['connected'], ['connected']]);
  });

  it('keeps signals while the socket is down and sends them after', async () => {
    const { world, ana, bo } = await pair();
    ana.session.setOnline(false);
    const before = world.posts.filter(({ from }) => from === 'ana').length;
    await ana.session.setVideo(true);
    await world.clock.advance(1_000);
    expect(world.posts.filter(({ from }) => from === 'ana')).toHaveLength(before);
    ana.session.setOnline(true);
    await world.clock.advance(3_000);
    expect(bo.session.view().peers[0].video).toBe(true);
    expect([links(ana), links(bo)]).toEqual([['connected'], ['connected']]);
  });

  it('connects again to someone whose app started over', async () => {
    const { world, ana, bo } = await pair();
    bo.session.end('failed');
    const again = await world.enter('bo');
    await world.clock.advance(15_000);
    expect([links(ana), links(again)]).toEqual([['connected'], ['connected']]);
    expect(live(ana)).toHaveLength(1);
  });

  it('hangs up when nobody can be reached', async () => {
    const world = createWorld(['ana', 'bo']);
    world.route(() => []);
    const ana = await world.enter('ana');
    await world.clock.advance(46_000);
    expect(ana.ends).toEqual(['lost']);
    expect(ana.open.size).toBe(0);
  });

  it('stops the picture when only sound fits, then tries again', async () => {
    const { world, ana, bo } = await pair();
    await ana.session.setVideo(true);
    await world.clock.advance(10_000);
    const pairReport = { type: 'candidate-pair', state: 'succeeded', nominated: true, currentRoundTripTime: 0.1, availableOutgoingBitrate: 60_000 };
    ana.connections[0].stats = [['pair', pairReport]];
    await world.clock.advance(7_000);
    expect(ana.session.view()).toMatchObject({ video: true, isAudioOnly: true });
    expect(ana.connections[0].encodings[1].active).toBe(false);
    expect(bo.session.view().peers[0].video).toBe(false);
    ana.connections[0].stats = [{ ...pairReport, availableOutgoingBitrate: 3_000_000 }];
    await world.clock.advance(20_000);
    expect(ana.session.view().isAudioOnly).toBe(false);
    expect(ana.connections[0].encodings[1]).toMatchObject({ active: true, maxBitrate: 2_500_000 });
    expect(bo.session.view().peers[0].video).toBe(true);
  });

  it('shows who speaks and whose line is weak', async () => {
    const { world, ana } = await pair();
    let seconds = 0;
    const report = (energy: number, currentRoundTripTime: number) => [
      { type: 'inbound-rtp', kind: 'audio', totalAudioEnergy: energy, totalSamplesDuration: ++seconds },
      { type: 'candidate-pair', state: 'succeeded', nominated: true, currentRoundTripTime },
    ];
    for (const energy of [0, 0.01, 0.02]) {
      ana.connections[0].stats = report(energy, 0.9);
      await world.clock.advance(1_000);
    }
    expect(ana.session.view().peers[0]).toMatchObject({ speaking: true, isWeak: true });
    ana.connections[0].stats = report(0.02, 0.05);
    await world.clock.advance(1_000);
    expect(ana.session.view().peers[0]).toMatchObject({ speaking: false, isWeak: false });
  });
});

describe('people coming and going', () => {
  it('lets a third join, and stays on when one leaves', async () => {
    const world = createWorld(['ana', 'bo'], { isGroup: true });
    const ana = await world.enter('ana');
    const bo = await world.enter('bo');
    await ana.session.setVideo(true);
    await world.clock.advance(1_000);
    const cy = await world.join('cy');
    await world.clock.advance(1_000);
    for (const person of [ana, bo, cy]) expect(links(person)).toEqual(['connected', 'connected']);
    expect(cy.session.view().peers.find(({ userId }) => userId === 'ana')?.video).toBe(true);
    expect(ana.connections[0].encodings[1].scaleResolutionDownBy).toBe(1.5);

    world.leave('bo');
    await world.clock.advance(100);
    expect(ana.session.view().peers.map(({ userId }) => userId)).toEqual(['cy']);
    expect(ana.connections[0].encodings.length && live(ana)).toHaveLength(1);
    expect(bo.open.size).toBe(0);

    world.leave('cy');
    expect(ana.ends).toEqual(['ended']);
    expect(ana.open.size).toBe(0);
    expect(FakeConnection.all.every(({ signalingState }) => signalingState === 'closed')).toBe(true);
  });

  it('connects six people to each other', async () => {
    const everyone = ['ana', 'bo', 'cy', 'di', 'ed', 'fay'];
    const world = createWorld(everyone, { isGroup: true });
    const people = [];
    for (const userId of everyone) people.push(await world.enter(userId));
    await world.clock.advance(5_000);
    for (const person of people) expect(links(person)).toEqual(Array(5).fill('connected'));
  });

  it('keeps the first signals of someone the server names a moment later', async () => {
    const world = createWorld(['ana'], { isGroup: true });
    const ana = await world.enter('ana');
    world.call.participants.push({ userId: 'bo', deviceId: 'bo1' });
    const bo = await world.enter('bo');
    await world.clock.advance(1_000);
    expect(ana.session.view().peers).toEqual([]);
    await world.clock.advance(5_000);
    expect([links(ana), links(bo)]).toEqual([['connected'], ['connected']]);
  });

  it('moves to the device that joined last', async () => {
    const { world, ana, bo } = await pair();
    await world.clock.advance(5_000);
    const tablet = await world.join('bo', 'bo2');
    bo.session.update({ ...world.call });
    await world.clock.advance(5_000);
    expect(bo.ends).toEqual(['elsewhere']);
    expect(bo.open.size).toBe(0);
    expect([links(ana), links(tablet)]).toEqual([['connected'], ['connected']]);
    expect(ana.session.view().peers.map(({ deviceId }) => deviceId)).toEqual(['bo2']);
  });

  it('tells the server every minute that it is still here, with or without the socket', async () => {
    const { world, ana, bo } = await pair();
    const beats = () => world.beats.filter(({ userId }) => userId === 'ana').length;
    await world.clock.advance(60_000);
    expect(beats()).toBe(1);
    ana.session.setOnline(false);
    await world.clock.advance(60_000);
    expect(beats()).toBe(2);
    // Out of reach: it asks sooner, well inside the three minutes the server waits.
    world.refuse(new Error('offline'));
    await world.clock.advance(60_000);
    const failed = beats();
    await world.clock.advance(30_000);
    expect(beats()).toBe(failed + 2);
    expect([links(ana), links(bo)]).toEqual([['connected'], ['connected']]);
    world.refuse(null);
    world.call.status = 'ended';
    await world.clock.advance(15_000);
    expect(ana.ends).toEqual(['ended']);
  });

  it('learns which of two devices that answered at once has the call', async () => {
    const { world, ana, bo } = await pair();
    const tablet = await world.join('bo', 'bo2');
    bo.session.update({ ...world.call });
    expect(bo.ends).toEqual([]);
    await world.clock.advance(5_000);
    expect(bo.ends).toEqual(['elsewhere']);
    expect(bo.open.size).toBe(0);
    expect([ana.ends, tablet.ends]).toEqual([[], []]);
    expect([links(ana), links(tablet)]).toEqual([['connected'], ['connected']]);
  });

  it('ends by itself when nobody else is there', async () => {
    const world = createWorld(['ana'], { isGroup: true });
    const ana = await world.enter('ana');
    await world.clock.advance(59_000);
    expect(ana.ends).toEqual([]);
    await world.clock.advance(2_000);
    expect(ana.ends).toEqual(['ended']);
    expect(ana.open.size).toBe(0);
  });

  it('talks on while the live socket closes and returns', async () => {
    const { world, ana, bo } = await pair();
    for (let round = 0; round < 3; round++) {
      for (const person of [ana, bo]) person.session.setOnline(false);
      await world.clock.advance(4_000);
      expect([links(ana), links(bo)]).toEqual([['connected'], ['connected']]);
      for (const person of [ana, bo]) person.session.setOnline(true);
      await world.clock.advance(600_000);
    }
    expect([ana.ends, bo.ends]).toEqual([[], []]);
    expect([ana.connections.length, bo.connections.length]).toEqual([1, 1]);
    expect([links(ana), links(bo)]).toEqual([['connected'], ['connected']]);
  });

  it('ignores an old event that says the call still rings', async () => {
    const { world, ana } = await pair();
    ana.session.update({ ...world.call, status: 'ringing', participants: [{ userId: 'ana', deviceId: 'ana1' }] });
    expect(links(ana)).toEqual(['connected']);
  });
});

describe('hostile signals', () => {
  /** Sealed for `to` by someone who knows the call's key. */
  const stamped = (clock: Clock, to: string, signal: CallSignal, later = 0): CallSignal => ({ ...signal, n: clock.now() + later, toDeviceId: to });
  const offer: CallSignal = { type: 'description', description: { type: 'offer', sdp: 'v=0\r\no=- 999 1 IN IP4 6.6.6.6\r\na=x-tracks:audio:evil\r\na=candidate:from 999\r\n' } };

  it('never opens a connection for someone who is not in the call', async () => {
    const { world, ana } = await pair();
    for (let i = 0; i < 500; i++) ana.session.receive({ userId: `mallory${i % 20}`, deviceId: 'm', callId: 'call' }, stamped(world.clock, 'ana1', offer, i));
    ana.session.receive({ userId: 'bo', deviceId: 'another', callId: 'call' }, stamped(world.clock, 'ana1', offer));
    await world.clock.advance(20_000);
    expect(ana.connections).toHaveLength(1);
    expect(ana.session.view().peers.map(({ userId }) => userId)).toEqual(['bo']);
    expect(links(ana)).toEqual(['connected']);
  });

  it('drops signals for another call and from this person’s own id', async () => {
    const { world, ana } = await pair();
    ana.session.receive({ userId: 'bo', deviceId: 'bo1', callId: 'other' }, stamped(world.clock, 'ana1', { type: 'media', audio: false, video: true }));
    ana.session.receive({ userId: 'ana', deviceId: 'ana2', callId: 'call' }, stamped(world.clock, 'ana1', offer));
    await world.clock.advance(3_000);
    expect(ana.session.view().peers[0].audio).toBe(true);
    expect(ana.connections).toHaveLength(1);
  });

  it('outlives nonsense from someone in the call', async () => {
    const { world, ana, bo } = await pair();
    const from = { userId: 'bo', deviceId: 'bo1', callId: 'call' };
    const nonsense: CallSignal[] = [
      { type: 'description', description: { type: 'answer', sdp: 'nonsense' } },
      { type: 'description', description: { type: 'rollback', sdp: '' } },
      { type: 'candidate', candidate: { candidate: 'nonsense', sdpMid: null, sdpMLineIndex: null } },
      { type: 'candidate', candidate: null },
    ];
    nonsense.forEach((signal, index) => ana.session.receive(from, stamped(world.clock, 'ana1', signal, index)));
    await world.clock.advance(100);
    await bo.session.setVideo(true);
    await world.clock.advance(2_000);
    expect(links(ana)).toEqual(['connected']);
    expect(ana.session.view().peers[0].video).toBe(true);
  });

  it('refuses a signal that is repeated, unstamped or meant for another device', async () => {
    const { world, ana, bo } = await pair();
    const from = { userId: 'bo', deviceId: 'bo1', callId: 'call' };
    await bo.session.setAudio(false);
    await world.clock.advance(100);
    await bo.session.setAudio(true);
    await world.clock.advance(100);
    expect(ana.session.view().peers[0].audio).toBe(true);
    for (const { from: sender, signal } of [...world.posts]) if (sender === 'bo') ana.session.receive(from, signal);
    const mute: CallSignal = { type: 'media', audio: false, video: false };
    ana.session.receive(from, mute);
    ana.session.receive(from, stamped(world.clock, 'ana2', mute));
    await world.clock.advance(3_000);
    expect(ana.session.view().peers[0].audio).toBe(true);
    expect(links(ana)).toEqual(['connected']);
    expect(ana.connections).toHaveLength(1);
  });

  it('gives one person only so many connections and addresses', async () => {
    const { world, ana } = await pair();
    const from = { userId: 'bo', deviceId: 'bo1', callId: 'call' };
    for (let i = 0; i < 100; i++) {
      const sdp = `v=0\r\no=- 9${i} 1 IN IP4 6.6.6.6\r\na=x-tracks:audio:evil\r\n`;
      ana.session.receive(from, stamped(world.clock, 'ana1', { type: 'description', description: { type: 'offer', sdp } }));
      await world.clock.advance(40);
    }
    expect(ana.connections.length).toBeLessThanOrEqual(4);
    for (let i = 0; i < 1_000; i++) {
      const candidate = { candidate: `10.0.0.${i}`, sdpMid: '0', sdpMLineIndex: 0 };
      ana.session.receive(from, stamped(world.clock, 'ana1', { type: 'candidate', candidate }, i));
    }
    await world.clock.advance(100);
    expect(ana.connections.reduce((sum, { tried }) => sum + tried, 0)).toBeLessThanOrEqual(200);
  });
});

describe('a security key that changed', () => {
  it('connects to them only once this person has accepted it', async () => {
    const world = createWorld(['ana', 'bo']);
    world.trust.set('bo', 'changed');
    const ana = await world.enter('ana');
    const bo = await world.enter('bo');
    await world.clock.advance(10_000);
    expect(ana.connections).toHaveLength(0);
    expect(ana.session.view().peers).toMatchObject([{ userId: 'bo', trust: 'changed', link: 'connecting', stream: null }]);
    // Nothing of this device, its addresses included, went to them.
    expect(world.posts.filter(({ from }) => from === 'ana')).toEqual([]);
    world.trust.set('bo', 'known');
    await world.clock.advance(8_000);
    expect([links(ana), links(bo)]).toEqual([['connected'], ['connected']]);
  });

  it('cuts them off when it changes during the call', async () => {
    const { world, ana } = await pair();
    world.trust.set('bo', 'changed');
    await world.clock.advance(1_000);
    expect(live(ana)).toHaveLength(0);
    expect(ana.session.view().peers).toMatchObject([{ userId: 'bo', trust: 'changed' }]);
  });

  it('waits for a key it does not know yet, and keeps what they sent meanwhile', async () => {
    const world = createWorld(['ana', 'bo']);
    world.trust.set('ana', 'unknown');
    const ana = await world.enter('ana');
    const bo = await world.enter('bo');
    await world.clock.advance(500);
    expect(bo.connections).toHaveLength(0);
    world.trust.set('ana', 'known');
    await world.clock.advance(1_500);
    expect([links(ana), links(bo)]).toEqual([['connected'], ['connected']]);
  });
});

describe('sound and picture', () => {
  it('neither sends nor plays anything during a phone call, and returns as it was', async () => {
    const { world, ana, bo } = await pair();
    ana.session.setHeld(true);
    await world.clock.advance(100);
    expect(bo.session.view().peers[0].audio).toBe(false);
    expect([...ana.open].map(({ enabled }) => enabled)).toEqual([false]);
    expect(ana.connections[0].heard.map(({ enabled }) => enabled)).toEqual([false]);
    // Muting meanwhile counts for afterwards.
    await ana.session.setAudio(false);
    expect(ana.session.view()).toMatchObject({ audio: false, isHeld: true });
    await ana.session.setAudio(true);
    expect([...ana.open][0].enabled).toBe(false);
    ana.session.setHeld(false);
    await world.clock.advance(100);
    expect(bo.session.view().peers[0].audio).toBe(true);
    expect(ana.connections[0].heard[0].enabled).toBe(true);
  });

  it('mutes without closing the microphone, and says so', async () => {
    const { world, ana, bo } = await pair();
    await ana.session.setAudio(false);
    await world.clock.advance(100);
    expect(bo.session.view().peers[0].audio).toBe(false);
    expect(ana.open.size).toBe(1);
  });

  it('frees the camera when it is turned off, and after the call', async () => {
    const { world, ana } = await pair();
    await ana.session.setVideo(true);
    expect(ana.open.size).toBe(2);
    await ana.session.setVideo(false);
    expect(ana.open.size).toBe(1);
    // Ending while the camera still opens must not leave it on.
    const opening = ana.session.setVideo(true);
    ana.session.end('left');
    await opening;
    await world.clock.advance(100);
    expect(ana.open.size).toBe(0);
    expect(ana.ends).toEqual(['left']);
  });
});

// ---------------------------------------------------------------------------
// The call a device is in
// ---------------------------------------------------------------------------

function createPhone(clock: Clock = createClock()) {
  const events = new Set<(event: { call: CallSummary }) => void>();
  const log: string[] = [];
  const open = new Set<CallTrack>();
  const make = (change: Partial<CallSummary> = {}): CallSummary => ({
    id: 'call',
    conversationId: 'chat',
    startedBy: 'ana',
    video: false,
    status: 'ringing',
    startedAt: '',
    answeredAt: null,
    participants: [{ userId: 'ana', deviceId: 'ana1' }],
    ...change,
  });
  const me = { userId: 'me', deviceId: 'phone' };
  const answers = {
    microphone: async () => track('mic', 'audio'),
    start: async () => make({ startedBy: 'me', participants: [me] }),
    join: async () => make({ status: 'active', participants: [{ userId: 'ana', deviceId: 'ana1' }, me] }),
    leave: async () => {},
    here: async (): Promise<'here' | 'moved' | 'ended'> => 'here',
    servers: async (): Promise<[]> => {
      throw new Error('offline');
    },
    mayRing: (): boolean | Promise<boolean> => true,
  };
  const bridge: CallBridge = {
    deviceId: async () => 'phone',
    onEvent: (listener) => {
      events.add(listener);
      return () => void events.delete(listener);
    },
    onSignal: () => () => {},
    onConnection: () => () => {},
    sendSignal: async () => {},
    startCall: async () => {
      log.push('start');
      return answers.start();
    },
    joinCall: async () => {
      log.push('join');
      return answers.join();
    },
    leaveCall: async () => {
      log.push('leave');
      return answers.leave();
    },
    declineCall: async () => void log.push('decline'),
    stillHere: async () => {
      log.push('here');
      return answers.here();
    },
    iceServers: async () => {
      log.push('servers');
      return answers.servers();
    },
  };
  const keep = async (opening: Promise<CallTrack>) => {
    const opened = await opening;
    open.add(opened);
    return opened;
  };
  const controller = createCallController({
    bridge,
    connect: () => new FakeConnection(),
    createStream: () => ({ id: 'local' }),
    openMicrophone: () => keep(answers.microphone()),
    openCamera: () => keep(Promise.resolve(track('camera', 'video'))),
    closeTrack: (closed) => void open.delete(closed),
    schedule: clock.schedule,
    now: clock.now,
    trust: () => 'known',
    reread: () => {},
    mayRing: () => answers.mayRing(),
  });
  controller.setUser('me');
  return { clock, controller, log, open, answers, make, me, emit: (call: CallSummary) => events.forEach((listener) => listener({ call })) };
}

describe('what the screen says', () => {
  it('writes the time of a call', () => {
    expect([0, 7_900, 247_000, 3_729_000].map(callTime)).toEqual(['0:00', '0:07', '4:07', '1:02:09']);
  });

  it('follows a call from ringing to its end', async () => {
    const phone = createPhone();
    const line = () => callLine(phone.controller.view()!, phone.clock.now());
    phone.emit(phone.make({ video: true }));
    expect(line()).toBe('Video call');
    await phone.controller.join({ callId: 'call', conversationId: 'chat', video: false });
    expect(line()).toBe('Connecting');
    phone.controller.hangUp();
    expect(line()).toBe('Call ended');
  });
});

describe('the call a device is in', () => {
  const ringing = { callId: 'call', conversationId: 'chat', video: false };

  it('rings, answers and talks', async () => {
    const phone = createPhone();
    phone.emit(phone.make());
    expect(phone.controller.view()).toMatchObject({ phase: 'incoming', callId: 'call', isVideo: false });
    await phone.controller.join(ringing);
    expect(phone.controller.view()).toMatchObject({ phase: 'active', audio: true, video: false, answeredAt: phone.clock.now() });
    phone.controller.hangUp();
    expect(phone.controller.view()).toMatchObject({ phase: 'ended', end: 'left' });
    await phone.clock.advance(3_000);
    expect(phone.controller.view()).toBeNull();
    expect(phone.log).toEqual(['join', 'servers', 'leave']);
    expect(phone.open.size).toBe(0);
  });

  it('stops ringing when it is answered elsewhere, cancelled, declined or late, and never rings twice', async () => {
    for (const stop of [
      (phone: ReturnType<typeof createPhone>) => phone.emit(phone.make({ status: 'active', participants: [{ userId: 'me', deviceId: 'tablet' }] })),
      (phone: ReturnType<typeof createPhone>) => phone.emit(phone.make({ status: 'ended', participants: [] })),
      (phone: ReturnType<typeof createPhone>) => phone.controller.stopRinging('call'),
      (phone: ReturnType<typeof createPhone>) => phone.controller.decline(),
      (phone: ReturnType<typeof createPhone>) => phone.clock.advance(45_000),
    ]) {
      const phone = createPhone();
      phone.controller.ring(ringing);
      expect(phone.controller.view()?.phase).toBe('incoming');
      await stop(phone);
      expect(phone.controller.view()).toBeNull();
      phone.emit(phone.make());
      phone.controller.ring(ringing);
      expect(phone.controller.view()).toBeNull();
    }
  });

  it('does not ring over a call, or for its own', async () => {
    const phone = createPhone();
    phone.emit(phone.make({ id: 'mine', startedBy: 'me', participants: [{ userId: 'me', deviceId: 'tablet' }] }));
    expect(phone.controller.view()).toBeNull();
    await phone.controller.start('chat', true);
    phone.controller.ring({ ...ringing, callId: 'second' });
    expect(phone.controller.view()).toMatchObject({ phase: 'calling', callId: 'call', video: true });
    await expect(phone.controller.join({ ...ringing, callId: 'second' })).rejects.toThrow();
  });

  it('says when nobody answers, and when they decline', async () => {
    const phone = createPhone();
    await phone.controller.start('chat', false);
    await phone.clock.advance(45_000);
    expect(phone.controller.view()).toMatchObject({ phase: 'ended', end: 'unanswered' });
    expect(phone.log).toEqual(['start', 'servers', 'leave']);

    const other = createPhone();
    await other.controller.start('chat', false);
    other.emit(other.make({ status: 'ended', participants: [] }));
    expect(other.controller.view()).toMatchObject({ phase: 'ended', end: 'declined' });
    expect(other.log).toEqual(['start', 'servers']);
  });

  it('starts the timer when they answer', async () => {
    const phone = createPhone();
    await phone.controller.start('chat', false);
    expect(phone.controller.view()?.answeredAt).toBeNull();
    await phone.clock.advance(4_000);
    phone.emit(phone.make({ startedBy: 'me', status: 'active', participants: [phone.me, { userId: 'ana', deviceId: 'ana1' }] }));
    expect(phone.controller.view()).toMatchObject({ phase: 'active', answeredAt: phone.clock.now() });
    expect(phone.controller.view()?.peers).toHaveLength(1);
    await phone.clock.advance(44_000);
    expect(phone.controller.view()?.phase).toBe('active');
  });

  it('joins the call that is already on in the chat', async () => {
    const phone = createPhone();
    phone.answers.start = async () => phone.make({ status: 'active' });
    await phone.controller.start('chat', false);
    expect(phone.log).toEqual(['start', 'join', 'servers']);
    expect(phone.controller.view()?.phase).toBe('active');
  });

  it('goes on without a refused microphone, and asks before anyone rings', async () => {
    const phone = createPhone();
    let refuse = () => {};
    phone.answers.microphone = () => new Promise((_, reject) => (refuse = () => reject(new Error('refused'))));
    const starting = phone.controller.start('chat', false);
    await settle();
    expect(phone.log).toEqual([]);
    refuse();
    await starting;
    expect(phone.controller.view()).toMatchObject({ phase: 'calling', audio: false, isMicrophoneBlocked: true });
    await phone.controller.join(ringing);
    const retry = phone.controller.setAudio(true);
    await settle();
    refuse();
    await expect(retry).rejects.toThrow('refused');
  });

  it('leaves a call that began after they hung up', async () => {
    const phone = createPhone();
    let answer = (_: CallSummary) => {};
    phone.answers.start = () => new Promise((resolve) => (answer = resolve));
    const starting = phone.controller.start('chat', false);
    await settle();
    phone.controller.hangUp();
    answer(phone.make({ startedBy: 'me', participants: [phone.me] }));
    await starting;
    expect(phone.log).toEqual(['start', 'leave']);
    expect(phone.open.size).toBe(0);
    await phone.clock.advance(3_000);
    expect(phone.controller.view()).toBeNull();
  });

  it('closes the microphone the moment they hang up or sign out, whatever still waits', async () => {
    const never = () => new Promise<never>(() => {});
    for (const stop of [
      (phone: ReturnType<typeof createPhone>) => phone.controller.hangUp(),
      (phone: ReturnType<typeof createPhone>) => phone.controller.setUser(null),
      (phone: ReturnType<typeof createPhone>) => void phone.controller.leaveNow(),
    ]) {
      for (const slow of ['join', 'servers'] as const) {
        const phone = createPhone();
        phone.answers[slow] = never;
        void phone.controller.join(ringing, true);
        await settle();
        expect(phone.open.size).toBe(2);
        stop(phone);
        expect(phone.open.size).toBe(0);
        expect(phone.log.at(-1)).toBe('leave');
      }
    }
  });

  it('closes a microphone that opens after they hung up', async () => {
    const phone = createPhone();
    let open = (_: CallTrack) => {};
    phone.answers.microphone = () => new Promise((resolve) => (open = resolve));
    phone.answers.join = () => new Promise(() => {});
    void phone.controller.join(ringing, true);
    await settle();
    phone.controller.hangUp();
    open(track('mic', 'audio'));
    await settle();
    // The camera is not even asked for.
    expect(phone.open.size).toBe(0);
    await phone.clock.advance(3_000);
    expect(phone.controller.view()).toBeNull();
  });

  it('gives up on a join after eight seconds, and leaves again if it went through after all', async () => {
    const phone = createPhone();
    let answer = (_: CallSummary) => {};
    phone.answers.join = () => new Promise((resolve) => (answer = resolve));
    void phone.controller.join(ringing);
    await phone.clock.advance(7_900);
    expect(phone.controller.view()?.phase).toBe('starting');
    await phone.clock.advance(200);
    expect(phone.controller.view()).toMatchObject({ phase: 'ended', end: 'failed' });
    expect(phone.open.size).toBe(0);
    expect(phone.log).toEqual(['join', 'leave']);
    answer(phone.make({ status: 'active', participants: [phone.me] }));
    await settle();
    expect(phone.log).toEqual(['join', 'leave', 'leave']);
  });

  it('goes on without relays when they take too long', async () => {
    const phone = createPhone();
    phone.answers.servers = () => new Promise(() => {});
    void phone.controller.join(ringing);
    await phone.clock.advance(8_100);
    expect(phone.controller.view()?.phase).toBe('active');
  });

  it('asks whether it is still in the call and never joins again', async () => {
    const phone = createPhone();
    phone.answers.join = async () => phone.make({ status: 'active', participants: [phone.me] });
    await phone.controller.join(ringing);
    await phone.clock.advance(60_000);
    expect(phone.log.slice(0, 3)).toEqual(['join', 'servers', 'here']);
    expect(phone.log.filter((step) => step === 'join')).toHaveLength(1);
  });

  it('says so and closes the microphone when another device has the call', async () => {
    const phone = createPhone();
    // Nobody to connect to in this test, so the call must not end for that first.
    phone.answers.join = async () => phone.make({ status: 'active', participants: [phone.me] });
    phone.answers.here = async () => 'moved';
    await phone.controller.join(ringing);
    await phone.clock.advance(59_000);
    await phone.clock.advance(1_000);
    expect(phone.controller.view()).toMatchObject({ phase: 'ended', end: 'elsewhere' });
    expect(callLine(phone.controller.view()!, 0)).toBe('On another device');
    expect(phone.open.size).toBe(0);
    expect(phone.log).not.toContain('leave');
  });

  it('stays quiet for muted chats and blocked callers', async () => {
    for (const isAllowed of [false, Promise.resolve(false)]) {
      const phone = createPhone();
      phone.answers.mayRing = () => isAllowed;
      phone.emit(phone.make());
      await settle();
      expect(phone.controller.view()).toBeNull();
    }
    const phone = createPhone();
    phone.answers.mayRing = async () => true;
    phone.emit(phone.make());
    await settle();
    expect(phone.controller.view()?.phase).toBe('incoming');
  });

  it('does not ring for someone just declined, though others still do', async () => {
    const phone = createPhone();
    phone.emit(phone.make());
    phone.controller.decline();
    phone.emit(phone.make({ id: 'second' }));
    expect(phone.controller.view()).toBeNull();
    phone.emit(phone.make({ id: 'other', startedBy: 'bo', participants: [{ userId: 'bo', deviceId: 'bo1' }] }));
    expect(phone.controller.view()).toMatchObject({ phase: 'incoming', callId: 'other' });
    phone.controller.stopRinging('other');
    await phone.clock.advance(60_000);
    phone.emit(phone.make({ id: 'third' }));
    expect(phone.controller.view()).toMatchObject({ phase: 'incoming', callId: 'third' });
  });

  it('stops a camera that opens after they left the app, and brings it back', async () => {
    const phone = createPhone();
    let answer = (_: CallSummary) => {};
    phone.answers.join = () => new Promise((resolve) => (answer = resolve));
    void phone.controller.join(ringing, true);
    await settle();
    phone.controller.setOnScreen(false);
    answer(phone.make({ status: 'active', video: true, participants: [{ userId: 'ana', deviceId: 'ana1' }, phone.me] }));
    await settle();
    expect(phone.controller.view()).toMatchObject({ phase: 'active', video: true });
    await phone.clock.advance(1_100);
    expect(phone.controller.view()?.video).toBe(false);
    expect(phone.open.size).toBe(1);
    phone.controller.setOnScreen(true);
    await settle();
    expect(phone.controller.view()?.video).toBe(true);
  });

  it('joins a video call with the camera off and offers to turn it on', async () => {
    const phone = createPhone();
    phone.answers.join = async () => phone.make({ status: 'active', video: true, participants: [{ userId: 'ana', deviceId: 'ana1' }, phone.me] });
    await phone.controller.join({ ...ringing, video: true }, false);
    expect(phone.controller.view()).toMatchObject({ isVideo: true, video: false, isCameraOffered: true });
    await phone.controller.setVideo(true);
    expect(phone.controller.view()).toMatchObject({ video: true, isCameraOffered: false });
  });

  it('waits for the server before signing out, but not longer than two seconds', async () => {
    const phone = createPhone();
    let finish = () => {};
    phone.answers.leave = () => new Promise((resolve) => (finish = () => resolve()));
    await phone.controller.join(ringing);
    let isDone = false;
    void phone.controller.leaveNow().then(() => (isDone = true));
    expect(phone.open.size).toBe(0);
    await phone.clock.advance(1_000);
    expect(isDone).toBe(false);
    finish();
    await settle();
    expect(isDone).toBe(true);

    const slow = createPhone();
    slow.answers.leave = () => new Promise(() => {});
    await slow.controller.join(ringing);
    let isGone = false;
    void slow.controller.leaveNow().then(() => (isGone = true));
    await slow.clock.advance(2_100);
    expect(isGone).toBe(true);
  });

  it('shows why a call could not start', async () => {
    const phone = createPhone();
    phone.answers.start = async () => {
      throw new Error('This group is too large to call.');
    };
    await phone.controller.start('chat', false);
    expect(phone.controller.view()).toMatchObject({ phase: 'ended', end: 'failed', error: 'This group is too large to call.' });
    expect(phone.open.size).toBe(0);
  });

  it('tries to leave again when the network is down, and stops when refused', async () => {
    const phone = createPhone();
    phone.answers.leave = async () => {
      throw phone.log.length < 5 ? new Error('offline') : Object.assign(new Error('over'), { status: 409 });
    };
    await phone.controller.start('chat', false);
    phone.controller.hangUp();
    await phone.clock.advance(60_000);
    expect(phone.log).toEqual(['start', 'servers', 'leave', 'leave', 'leave']);
  });

  it('hangs up on signing out', async () => {
    const phone = createPhone();
    await phone.controller.join(ringing);
    phone.controller.setUser(null);
    expect(phone.controller.view()).toBeNull();
    expect(phone.log).toEqual(['join', 'servers', 'leave']);
    expect(phone.open.size).toBe(0);
    await expect(phone.controller.start('chat', false)).rejects.toThrow();
  });
});
