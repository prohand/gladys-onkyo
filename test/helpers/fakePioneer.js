// -----------------------------------------------------------------------------
// A pretend legacy Pioneer receiver (plain text on port 8102) at the other end
// of a pretend TCP socket: the PioneerConnection twin of fakeReceiver.js.
//
// It answers questions (`?P`, `?V`...) with its state and orders (`PO`,
// `120VL`, `19FN`...) with the new state, like the real thing; `?RGBxx` with
// the name of the inputs it has, `E06` for the others. `commands` is
// everything Gladys sent, `push()` a change made on the receiver itself.
// -----------------------------------------------------------------------------

import { EventEmitter } from 'node:events';

export function createFakePioneer({
  state = {},
  names = { 25: 'BD', '04': 'DVD', 19: 'HDMI 1', 20: 'Chromecast', '01': 'CD' },
  model = '<006><VSX-528/KUXJ>',
  refuse = false,
} = {}) {
  const pioneer = {
    state: { power: '0', volume: 120, mute: '1', fn: '19', sr: '0009', ...state },
    names,
    model,
    refuse,
    commands: [],
    sockets: [],
  };

  const reply = (socket, line) => {
    if (!socket.destroyed) {
      setImmediate(() => socket.emit('data', Buffer.from(`${line}\r\n`, 'latin1')));
    }
  };

  const volume = () => `VOL${String(pioneer.state.volume).padStart(3, '0')}`;

  function handle(socket, line) {
    pioneer.commands.push(line);
    const { state } = pioneer;
    let match;
    if (line === '') {
      return;
    } else if (line === 'PO' || line === 'PF') {
      state.power = line === 'PO' ? '0' : '1';
      reply(socket, `PWR${state.power}`);
    } else if (line === '?P') {
      reply(socket, `PWR${state.power}`);
    } else if (line === 'VU' || line === 'VD') {
      state.volume = Math.max(0, Math.min(185, state.volume + (line === 'VU' ? 1 : -1)));
      reply(socket, volume());
    } else if ((match = /^(\d{3})VL$/.exec(line))) {
      state.volume = Number(match[1]);
      reply(socket, volume());
    } else if (line === '?V') {
      reply(socket, volume());
    } else if (line === 'MO' || line === 'MF' || line === 'MZ') {
      state.mute = { MO: '0', MF: '1', MZ: state.mute === '0' ? '1' : '0' }[line];
      reply(socket, `MUT${state.mute}`);
    } else if (line === '?M') {
      reply(socket, `MUT${state.mute}`);
    } else if ((match = /^(\d{2})FN$/.exec(line))) {
      state.fn = match[1];
      reply(socket, `FN${state.fn}`);
    } else if (line === '?F') {
      reply(socket, `FN${state.fn}`);
    } else if ((match = /^(\d{4})SR$/.exec(line))) {
      state.sr = match[1];
      reply(socket, `SR${state.sr}`);
    } else if (line === '?S') {
      reply(socket, `SR${state.sr}`);
    } else if ((match = /^\?RGB(\d{2})$/.exec(line))) {
      const name = pioneer.names[match[1]];
      reply(socket, name === undefined ? 'E06' : `RGB${match[1]}1${name}`);
    } else if (line === '?RGD') {
      if (pioneer.model) {
        reply(socket, `RGD${pioneer.model}`);
      }
    } else {
      reply(socket, 'E04');
    }
  }

  pioneer.socketFactory = () => {
    const socket = new EventEmitter();
    socket.destroyed = false;
    socket.setTimeout = () => {};
    socket.setNoDelay = () => {};
    socket.setKeepAlive = () => {};
    let pending = '';
    socket.write = (buffer, callback) => {
      pending += buffer.toString('latin1');
      const lines = pending.split('\r');
      pending = lines.pop();
      lines.forEach((line) => handle(socket, line));
      callback?.();
      return true;
    };
    socket.destroy = () => {
      if (socket.destroyed) {
        return;
      }
      socket.destroyed = true;
      setImmediate(() => socket.emit('close'));
    };
    pioneer.sockets.push(socket);
    setImmediate(() => {
      if (pioneer.refuse) {
        socket.emit('error', Object.assign(new Error('refused'), { code: 'ECONNREFUSED' }));
        socket.destroy();
        return;
      }
      socket.emit('connect');
    });
    return socket;
  };

  /** The receiver reports something on its own (remote, knob...). */
  pioneer.push = (line) => {
    pioneer.sockets.at(-1).emit('data', Buffer.from(`${line}\r\n`, 'latin1'));
  };

  return pioneer;
}
