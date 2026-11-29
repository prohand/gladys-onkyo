import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ReceiverHub } from '../src/hub.js';
import { Receiver } from '../src/onkyo/receiver.js';
import { normalizeConfig } from '../src/config.js';
import { buildZoneDevice, receiversFromDevices } from '../src/devices.js';
import { probeHost } from '../src/onkyo/discovery.js';
import {
  fromPioneer,
  parseModel,
  PIONEER_INPUTS,
  PIONEER_LISTENING_MODES,
  pioneerId,
  toPioneer,
} from '../src/onkyo/pioneer.js';
import { INPUTS, LISTENING_MODES } from '../src/onkyo/codes.js';
import { createFakeGladys } from './helpers/fakeGladys.js';
import { createFakePioneer } from './helpers/fakePioneer.js';
import { createFakeReceiver, settle, until } from './helpers/fakeReceiver.js';

const HOST = '192.168.1.50';
const ID = 'pioneer-192-168-1-50';
const MAIN = `ext:onkyo:receiver:${ID}`;

test('ISCP orders and questions become Pioneer lines', () => {
  assert.deepEqual(toPioneer('PWR01'), ['', 'PO']);
  assert.deepEqual(toPioneer('PWR00'), ['PF']);
  assert.deepEqual(toPioneer('PWRQSTN'), ['?P']);
  assert.deepEqual(toPioneer('MVL94'), ['148VL']);
  assert.deepEqual(toPioneer('MVLFF'), ['185VL']); // never past the top of the scale
  assert.deepEqual(toPioneer('MVLUP'), ['VU']);
  assert.deepEqual(toPioneer('MVLQSTN'), ['?V']);
  assert.deepEqual(toPioneer('AMTTG'), ['MZ']);
  assert.deepEqual(toPioneer('AMT01'), ['MO']);
  assert.deepEqual(toPioneer('SLI23'), ['01FN']);
  assert.deepEqual(toPioneer('SLI51'), ['19FN']);
  assert.deepEqual(toPioneer('SLIQSTN'), ['?F']);
  assert.deepEqual(toPioneer('LMD80'), ['0013SR']);
  assert.deepEqual(toPioneer('LMD00'), ['0009SR']);
  // What the legacy protocol does not have.
  assert.equal(toPioneer('SLI33'), null);
  assert.equal(toPioneer('LMD14'), null);
  assert.equal(toPioneer('NTCPLAY'), null);
  assert.equal(toPioneer('ZPW01'), null);
  assert.equal(toPioneer('MVLzz'), null);
});

test('Pioneer lines become ISCP messages', () => {
  assert.deepEqual(fromPioneer('PWR0'), { command: 'PWR', value: '01' });
  assert.deepEqual(fromPioneer('PWR1'), { command: 'PWR', value: '00' });
  assert.deepEqual(fromPioneer('PWR2'), { command: 'PWR', value: '00' });
  assert.deepEqual(fromPioneer('VOL161'), { command: 'MVL', value: 'A1' });
  assert.deepEqual(fromPioneer('VOL000'), { command: 'MVL', value: '00' });
  assert.deepEqual(fromPioneer('MUT0'), { command: 'AMT', value: '01' });
  assert.deepEqual(fromPioneer('MUT1'), { command: 'AMT', value: '00' });
  assert.deepEqual(fromPioneer('FN19'), { command: 'SLI', value: '51' });
  assert.deepEqual(fromPioneer('FN01'), { command: 'SLI', value: '23' });
  assert.deepEqual(fromPioneer('SR0001'), { command: 'LMD', value: '00' });
  assert.deepEqual(fromPioneer('SR0018'), { command: 'LMD', value: '80' });
  assert.deepEqual(fromPioneer('RGB201Chromecast '), { command: 'RGB', value: '20Chromecast' });
  assert.deepEqual(fromPioneer('RGD<006><VSX-528/KUXJ>'), { command: 'RGD', value: 'VSX-528' });
  for (const line of ['FL022020202056534', 'R', 'E04', 'B00', 'FN99', 'SR9999', 'LM0101']) {
    assert.equal(fromPioneer(line), null, line);
  }
});

test('model names, ids', () => {
  assert.equal(parseModel('<006><VSX-528/KUXJ>'), 'VSX-528');
  assert.equal(parseModel('SC-LX85'), 'SC-LX85');
  assert.equal(parseModel(''), '');
  assert.equal(pioneerId('192.168.1.50'), ID);
  assert.equal(pioneerId('Ampli.Salon.lan'), 'pioneer-ampli-salon-lan');
});

test('every Pioneer code round-trips, and lives in the ISCP code space', () => {
  const codes = new Set();
  for (const input of PIONEER_INPUTS) {
    assert.match(input.code, /^[0-9A-F]{2}$/);
    assert.ok(!codes.has(input.code), `input code ${input.code} used twice`);
    codes.add(input.code);
    assert.deepEqual(fromPioneer(`FN${input.fn}`), { command: 'SLI', value: input.code });
    assert.deepEqual(toPioneer(`SLI${input.code}`), [`${input.fn}FN`]);
  }
  const modes = new Set();
  for (const mode of PIONEER_LISTENING_MODES) {
    assert.match(mode.code, /^[0-9A-F]{2}$/);
    assert.ok(!modes.has(mode.code), `mode code ${mode.code} used twice`);
    modes.add(mode.code);
    for (const sr of mode.sr) {
      assert.deepEqual(fromPioneer(`SR${sr}`), { command: 'LMD', value: mode.code });
    }
  }
  // A code Pioneer had to invent never collides with an ISCP one of the
  // scene action lists: a scene picking "CD" never lands on another input.
  const iscpInputs = new Map(INPUTS.map((input) => [input.code, input.label]));
  for (const input of PIONEER_INPUTS.filter((i) => /^A/.test(i.code))) {
    assert.ok(!iscpInputs.has(input.code), input.code);
  }
  const iscpModes = new Set(LISTENING_MODES.map((mode) => mode.code));
  for (const mode of PIONEER_LISTENING_MODES.filter((m) => /^E/.test(m.code))) {
    assert.ok(!iscpModes.has(mode.code), mode.code);
  }
});

function pioneerReceiver(fake) {
  return new Receiver({
    id: ID,
    host: HOST,
    protocol: 'pioneer',
    socketFactory: fake.socketFactory,
    writeGapMs: 0,
    describeTimeoutMs: 20,
    reconnectBaseMs: 5,
  });
}

test('a legacy Pioneer: state read, inputs and model described, port 8102', async () => {
  const fake = createFakePioneer();
  const receiver = pioneerReceiver(fake);
  receiver.start();
  await until(() => receiver.description !== null);
  assert.equal(receiver.port, 8102);
  assert.equal(receiver.protocol, 'pioneer');
  assert.equal(receiver.volumeSteps, 185);
  assert.deepEqual(receiver.zones.main, { power: 1, volume: 120, mute: 0, source: '51' });
  assert.equal(receiver.main.listeningMode, '00');
  assert.equal(receiver.model, 'VSX-528');
  assert.deepEqual(
    receiver.description.inputs.map(({ code, label }) => `${code}=${label}`),
    ['10=BD', 'A0=DVD', '51=HDMI 1', '52=Chromecast', '23=CD'],
  );
  // ISCP questions it has no answer to are not sent at all.
  assert.ok(!fake.commands.some((line) => /NTI|NRI|QSTN/.test(line)));
  receiver.stop();
});

test('a legacy Pioneer: orders, pushes, and what it cannot do', async () => {
  const fake = createFakePioneer({ state: { power: '1' } });
  const receiver = pioneerReceiver(fake);
  receiver.start();
  await until(() => receiver.zones.main.power === 0);

  await receiver.setPower('main', true);
  assert.deepEqual(fake.commands.slice(-2), ['', 'PO']); // woken up first
  assert.ok(await receiver.waitFor('main', 'power', 1, 200));

  await receiver.setVolumeHex('main', '94');
  await until(() => receiver.zones.main.volume === 148);
  await receiver.setSource('main', '23');
  await until(() => receiver.zones.main.source === '23');
  assert.equal(fake.state.fn, '01');
  await receiver.setMute('main', 'toggle');
  assert.equal(await receiver.readMute('main'), 1);
  await receiver.setListeningMode('80');
  await until(() => receiver.main.listeningMode === '80');
  assert.equal(fake.state.sr, '0013');

  // The knob, and the front display text that comes with it.
  fake.push('FL022020202056534F4C');
  fake.push('VOL100');
  await until(() => receiver.zones.main.volume === 100);

  await assert.rejects(() => receiver.netKey('play'), /not available/);
  await assert.rejects(() => receiver.setSource('main', '33'), /not available/);
  assert.equal(await receiver.raw('NRIQSTN'), null); // "sent, no answer"
  assert.equal(await receiver.raw('MVLQSTN'), 'MVL94'); // 148, what the fake holds
  receiver.stop();
});

function pioneerHub(config = {}) {
  const fake = createFakePioneer();
  const gladys = createFakeGladys();
  const hub = new ReceiverHub(gladys, {
    createReceiver: (info) =>
      new Receiver({
        ...info,
        socketFactory: fake.socketFactory,
        writeGapMs: 0,
        describeTimeoutMs: 20,
        reconnectBaseMs: 5,
      }),
    probe: async ({ host }) =>
      host === HOST ? { id: ID, host, port: 8102, model: 'VSX-528', protocol: 'pioneer' } : null,
    scan: async () => [],
    reportDelayMs: 1,
  });
  hub.setConfig(normalizeConfig({ hosts: HOST, ...config }));
  return { fake, gladys, hub };
}

test('hub: a typed legacy Pioneer becomes one main-zone device without network player', async () => {
  const { gladys, hub } = pioneerHub({ zones: '3' });
  await hub.discover();
  await until(() => hub.list[0]?.description);
  await hub.publishDevices();
  const devices = gladys.discovered.at(-1);
  assert.deepEqual(
    devices.map((device) => device.external_id),
    [MAIN],
  );
  const [device] = devices;
  assert.equal(device.name, 'Pioneer VSX-528');
  const keys = device.features.map((feature) => feature.external_id.slice(MAIN.length + 1));
  assert.deepEqual(keys, [
    'power',
    'volume',
    'mute',
    'volume-up',
    'volume-down',
    'source',
    'listening-mode',
  ]);
  const source = device.features.find((feature) => feature.external_id.endsWith(':source'));
  assert.deepEqual(
    source.supported_options.map((option) => option.label),
    ['BD', 'DVD', 'HDMI 1', 'Chromecast', 'CD'],
  );
  const mode = device.features.find((feature) => feature.external_id.endsWith(':listening-mode'));
  assert.equal(mode.supported_options.length, PIONEER_LISTENING_MODES.length);
  assert.deepEqual(
    device.params.find((param) => param.name === 'PROTOCOL'),
    { name: 'PROTOCOL', value: 'pioneer' },
  );
  // Read back at the next start: same id, same protocol.
  assert.deepEqual(receiversFromDevices([device]), [
    { id: ID, host: HOST, port: 8102, model: 'VSX-528', protocol: 'pioneer' },
  ]);
  hub.stop();
});

test('hub: a legacy Pioneer volume is a percent of its 185 steps, under the cap', async () => {
  const { fake, gladys, hub } = pioneerHub({ max_volume: 50 });
  await hub.discover();
  const receiver = hub.list[0];
  await until(() => receiver.description);
  gladys.devices = [buildZoneDevice(gladys, receiver, 'main')];
  await hub.sync();
  await settle(20);
  assert.deepEqual(gladys.statesOf(`${MAIN}:volume`), [65]); // 120 of 185
  assert.deepEqual(gladys.statesOf(`${MAIN}:source`), [{ text: '51' }]);
  // No player on this protocol: nothing published for it.
  assert.equal(gladys.statesOf(`${MAIN}:now-playing`).length, 0);

  const volume = { external_id: `${MAIN}:volume` };
  await hub.handleSetValue(volume, 90);
  assert.equal(fake.commands.at(-1), '093VL'); // capped to 50 %: 93 of 185
  await until(() => gladys.statesOf(`${MAIN}:volume`).at(-1) === 50);

  const zone = hub.findZone(MAIN);
  assert.equal(zone.sourceName, 'HDMI 1');
  assert.equal(zone.listeningModeName, 'Stereo');
  hub.stop();
});

function byPort(handlers) {
  return ({ port }) => (handlers[port] ?? handlers.default).socketFactory();
}

function silentUdp() {
  return {
    on() {},
    close() {},
    send(_packet, _port, _host, callback) {
      callback?.();
    },
  };
}

test('probe: nothing on 60128, a legacy Pioneer on 8102', async () => {
  const pioneer = createFakePioneer();
  const nobody = createFakeReceiver({ refuse: true });
  const info = await probeHost(
    { host: HOST, port: 60128 },
    {
      socketFactory: silentUdp,
      timeoutMs: 50,
      tcpSocketFactory: byPort({ 8102: pioneer, default: nobody }),
    },
  );
  assert.deepEqual(info, { id: ID, host: HOST, port: 8102, model: 'VSX-528', protocol: 'pioneer' });
  assert.ok(pioneer.commands.includes('?P'));
});

test('probe: the oldest models, on port 23', async () => {
  const pioneer = createFakePioneer({ model: '' });
  const nobody = createFakeReceiver({ refuse: true });
  const info = await probeHost(
    { host: HOST, port: 60128 },
    {
      socketFactory: silentUdp,
      timeoutMs: 50,
      tcpSocketFactory: byPort({ 23: pioneer, default: nobody }),
    },
  );
  assert.deepEqual(info, { id: ID, host: HOST, port: 23, model: '', protocol: 'pioneer' });
});

test('probe: a typed Pioneer port goes straight to the legacy protocol', async () => {
  const pioneer = createFakePioneer();
  const eiscp = createFakeReceiver();
  const info = await probeHost(
    { host: HOST, port: 8102 },
    {
      socketFactory: silentUdp,
      timeoutMs: 50,
      tcpSocketFactory: byPort({ 8102: pioneer, default: eiscp }),
    },
  );
  assert.equal(info.protocol, 'pioneer');
  assert.equal(eiscp.commands.length, 0);
});

test('hub: a connected legacy Pioneer is not probed again (one connection only)', async () => {
  const { fake, hub } = pioneerHub();
  let probes = 0;
  const probe = hub.probe;
  hub.probe = (target) => {
    probes += 1;
    return probe(target);
  };
  await hub.discover();
  await until(() => hub.list[0]?.online);
  await hub.probeConfiguredHosts();
  assert.equal(probes, 1);
  assert.equal(fake.sockets.length, 1);
  hub.stop();
});
