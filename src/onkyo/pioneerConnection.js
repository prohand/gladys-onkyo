// -----------------------------------------------------------------------------
// A kept-open link to a legacy Pioneer receiver (port 8102, see pioneer.js).
//
// Everything an EiscpConnection does — reconnection, keep-alive, write queue,
// questions and their answers — is the same here; only the bytes on the wire
// change. The rest of the integration sends and receives ISCP, this class
// translates both ways.
// -----------------------------------------------------------------------------

import { createLogger } from '@gladysassistant/integration-sdk';
import { EiscpConnection } from './connection.js';
import {
  fromPioneer,
  inputNameQuestion,
  inputsFromNames,
  PIONEER_INPUTS,
  PIONEER_LISTENING_MODES,
  PIONEER_PORTS,
  PIONEER_VOLUME_STEPS,
  toPioneer,
} from './pioneer.js';

const logger = createLogger({ name: 'pioneer' });

// A line longer than this is a stream gone wrong, not an answer.
const MAX_LINE = 1024;

// How long the input names may take to come back, once all asked.
const NAMES_WAIT_MS = 1500;

export class PioneerConnection extends EiscpConnection {
  /**
   * @param {object} options same as EiscpConnection, `port` 8102 by default
   */
  constructor({ port = PIONEER_PORTS[0], ...options }) {
    // These receivers miss an order that follows another too closely.
    super({ port, writeGapMs: 100, ...options });
    this.protocol = 'pioneer';
    this.inputs = PIONEER_INPUTS;
    this.listeningModes = PIONEER_LISTENING_MODES;
    this.volumeSteps = PIONEER_VOLUME_STEPS;
  }

  encode(command) {
    const lines = toPioneer(command);
    return lines === null ? null : lines.map((line) => Buffer.from(`${line}\r`, 'ascii'));
  }

  createStreamParser(onMessage) {
    let pending = '';
    return (chunk) => {
      pending += chunk.toString('latin1');
      const lines = pending.split(/\r\n|\r|\n/);
      pending = lines.pop();
      if (pending.length > MAX_LINE) {
        pending = '';
      }
      for (const line of lines.map((text) => text.trim()).filter(Boolean)) {
        const message = fromPioneer(line);
        if (message) {
          onMessage({ unit: '1', ...message });
        } else if (!line.startsWith('FL')) {
          // FL is the front display text, pushed several times a second.
          logger.debug(`${this.host} <- ${line}`);
        }
      }
    };
  }

  /**
   * Write Pioneer questions that have no ISCP name (`?RGB19`, `?RGD`).
   * @param {string} line
   */
  sendRaw(line) {
    return this.enqueue(line, [Buffer.from(`${line}\r`, 'ascii')]);
  }

  /** The model the receiver gives (`?RGD`), or '' when it says nothing. */
  async readModel(timeoutMs = this.timings.queryTimeoutMs) {
    return new Promise((resolve) => {
      let timer = null;
      let finished = false;
      const done = (model) => {
        finished = true;
        clearTimeout(timer);
        this.off('message', onMessage);
        resolve(model);
      };
      const onMessage = (message) => {
        if (message.command === 'RGD') {
          done(message.value);
        }
      };
      this.on('message', onMessage);
      // The wait starts once the question is written, after the queue.
      this.sendRaw('?RGD').then(
        () => {
          if (!finished) {
            timer = setTimeout(() => done(''), timeoutMs);
          }
        },
        () => done(''),
      );
    });
  }

  /**
   * What the receiver has, in the shape of an NRI description: its inputs
   * (asked one by one, `?RGBxx`, with the names the user gave them) and its
   * model. Null when it answered none of it.
   */
  async describe(waitMs = NAMES_WAIT_MS) {
    const names = new Map();
    const onMessage = (message) => {
      if (message.command === 'RGB') {
        names.set(message.value.slice(0, 2), message.value.slice(2));
      }
    };
    this.on('message', onMessage);
    try {
      for (const input of PIONEER_INPUTS) {
        await this.sendRaw(inputNameQuestion(input.fn));
      }
      await new Promise((resolve) => setTimeout(resolve, waitMs));
    } finally {
      this.off('message', onMessage);
    }
    const model = await this.readModel(waitMs);
    const inputs = inputsFromNames(names);
    if (inputs.length === 0 && !model) {
      return null;
    }
    return { model, brand: 'Pioneer', friendlyName: '', id: '', zones: [], inputs };
  }
}
