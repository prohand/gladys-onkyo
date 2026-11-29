// -----------------------------------------------------------------------------
// The legacy Pioneer protocol (Pioneer receivers from about 2010 to 2015:
// VSX-5xx/8xx/9xx, SC-LX...), made before the Onkyo merger: no eISCP, no
// port 60128, but plain text lines ending with CR on TCP port 8102 (port 23 on
// the oldest models).
//
//   order "PO" (power on)          answer / push "PWR0" (on)
//   order "120VL" (volume 120)     answer / push "VOL120"
//   question "?F" (input)          answer / push "FN19" (HDMI 1)
//
// Like eISCP, the receiver pushes every change on its own. Rather than teach
// the rest of the integration a second language, this module TRANSLATES: the
// receiver code keeps sending ISCP commands (`PWR01`, `MVL28`, `SLI23`) and
// keeps receiving ISCP messages (`{ command: 'PWR', value: '01' }`).
//
// Inputs and listening modes live in the ISCP code space too: a Pioneer input
// takes the code of the ISCP input it is (CD is `23`, as on an Onkyo), so the
// input lists of the scene actions mean the same thing on both brands. Inputs
// ISCP has no code for get one ISCP leaves unused (HDMI n → `5n`, others `Ax`),
// listening modes likewise (`Ex`).
//
// Not translated (no such thing on these models, or not in this first
// version): zones 2 and 3, the network player, tuner presets.
// -----------------------------------------------------------------------------

export const PIONEER_PORTS = [8102, 23];

/** The volume scale: 0 (-80 dB) to 185 (+12 dB), in 0.5 dB steps. */
export const PIONEER_VOLUME_STEPS = 185;

/**
 * Inputs: `fn` is the Pioneer number (`19FN` selects HDMI 1, `FN19` reports
 * it), `code` the ISCP code the rest of the integration uses.
 */
export const PIONEER_INPUTS = [
  { code: '10', fn: '25', label: 'BD' },
  { code: 'A0', fn: '04', label: 'DVD' },
  { code: '12', fn: '05', label: 'TV/SAT' },
  { code: '01', fn: '06', label: 'SAT/CBL' },
  { code: '00', fn: '15', label: 'DVR/BDR' },
  { code: 'A1', fn: '10', label: 'VIDEO 1' },
  { code: 'A2', fn: '14', label: 'VIDEO 2' },
  { code: '02', fn: '49', label: 'GAME' },
  { code: '51', fn: '19', label: 'HDMI 1' },
  { code: '52', fn: '20', label: 'HDMI 2' },
  { code: '53', fn: '21', label: 'HDMI 3' },
  { code: '54', fn: '22', label: 'HDMI 4' },
  { code: '55', fn: '23', label: 'HDMI 5' },
  { code: '56', fn: '24', label: 'HDMI 6' },
  { code: '57', fn: '34', label: 'HDMI 7' },
  { code: '58', fn: '35', label: 'HDMI 8' },
  { code: 'A3', fn: '48', label: 'MHL' },
  { code: '23', fn: '01', label: 'CD' },
  { code: '20', fn: '03', label: 'CD-R/TAPE' },
  { code: '22', fn: '00', label: 'PHONO' },
  { code: '26', fn: '02', label: 'TUNER' },
  { code: '2B', fn: '26', label: 'NETWORK' },
  { code: '28', fn: '38', label: 'INTERNET RADIO' },
  { code: '27', fn: '44', label: 'MEDIA SERVER' },
  { code: 'A4', fn: '45', label: 'FAVORITES' },
  { code: '29', fn: '17', label: 'iPod/USB' },
  { code: 'A5', fn: '13', label: 'USB-DAC' },
  { code: '2E', fn: '33', label: 'ADAPTER PORT' },
  { code: '2D', fn: '46', label: 'AirPlay' },
  { code: 'A6', fn: '47', label: 'DMR' },
  { code: 'A7', fn: '41', label: 'PANDORA' },
  { code: 'A8', fn: '53', label: 'Spotify' },
  { code: '31', fn: '18', label: 'XM RADIO' },
  { code: '32', fn: '27', label: 'SIRIUS' },
  { code: 'A9', fn: '40', label: 'SiriusXM' },
  { code: '30', fn: '12', label: 'MULTI CH IN' },
].map((input) => ({ ...input, zones: ['main'] }));

/**
 * Listening modes: `sr` lists the Pioneer codes that mean this mode (the
 * receiver may report any of them), the first one is the one sent.
 */
export const PIONEER_LISTENING_MODES = [
  { code: '00', sr: ['0009', '0001'], label: 'Stereo' },
  { code: '02', sr: ['0010'], label: 'Standard' },
  { code: 'FF', sr: ['0006', '0005'], label: 'Auto Surround' },
  { code: 'E0', sr: ['0151'], label: 'Auto Level Control' },
  { code: '01', sr: ['0007'], label: 'Direct' },
  { code: '11', sr: ['0008'], label: 'Pure Direct' },
  { code: 'E1', sr: ['0012'], label: 'Pro Logic' },
  { code: '80', sr: ['0013', '0018'], label: 'PLII Movie' },
  { code: '81', sr: ['0014', '0019'], label: 'PLII Music' },
  { code: '86', sr: ['0015', '0020'], label: 'PLII Game' },
  { code: '82', sr: ['0016', '0037'], label: 'Neo:6 Cinema' },
  { code: '83', sr: ['0017', '0038'], label: 'Neo:6 Music' },
  { code: '05', sr: ['0101'], label: 'Action' },
  { code: 'E2', sr: ['0103'], label: 'Drama' },
  { code: 'E3', sr: ['0102'], label: 'Sci-Fi' },
  { code: 'E4', sr: ['0105'], label: 'Mono Film' },
  { code: 'E5', sr: ['0104'], label: 'Entertainment Show' },
  { code: 'E6', sr: ['0106'], label: 'Expanded Theater' },
  { code: '0B', sr: ['0116'], label: 'TV Surround' },
  { code: 'E7', sr: ['0118'], label: 'Advanced Game' },
  { code: 'E8', sr: ['0117'], label: 'Sports' },
  { code: '08', sr: ['0107'], label: 'Classical' },
  { code: '0A', sr: ['0110'], label: 'Rock/Pop' },
  { code: '09', sr: ['0109'], label: 'Unplugged' },
  { code: '0C', sr: ['0112'], label: 'Extended Stereo' },
  { code: 'E9', sr: ['0003'], label: 'Front Stage Surround Focus' },
  { code: 'EA', sr: ['0004'], label: 'Front Stage Surround Wide' },
  { code: 'EB', sr: ['0153'], label: 'Retriever Air' },
  { code: 'EC', sr: ['0113'], label: 'Phones Surround' },
];

const INPUT_BY_CODE = new Map(PIONEER_INPUTS.map((input) => [input.code, input]));
const INPUT_BY_FN = new Map(PIONEER_INPUTS.map((input) => [input.fn, input]));
const MODE_BY_CODE = new Map(PIONEER_LISTENING_MODES.map((mode) => [mode.code, mode]));
const MODE_BY_SR = new Map(
  PIONEER_LISTENING_MODES.flatMap((mode) => mode.sr.map((sr) => [sr, mode])),
);

/**
 * An ISCP command → the Pioneer line(s) to send (without the CR), or null
 * when the legacy protocol has no such command.
 * @param {string} command e.g. `PWR01`, `MVL28`, `SLIQSTN`
 * @returns {string[] | null}
 */
export function toPioneer(command) {
  const name = command.slice(0, 3);
  const value = command.slice(3);
  switch (name) {
    case 'PWR':
      // In standby, the receiver's command interface sleeps: an empty line
      // wakes it, the order that follows it is then heard.
      return { '01': ['', 'PO'], '00': ['PF'], QSTN: ['?P'] }[value] ?? null;
    case 'AMT':
      return { '01': ['MO'], '00': ['MF'], TG: ['MZ'], QSTN: ['?M'] }[value] ?? null;
    case 'MVL': {
      const fixed = { UP: ['VU'], DOWN: ['VD'], QSTN: ['?V'] }[value];
      if (fixed) {
        return fixed;
      }
      if (!/^[0-9A-F]{1,3}$/.test(value)) {
        return null;
      }
      const level = Math.min(Number.parseInt(value, 16), PIONEER_VOLUME_STEPS);
      return [`${String(level).padStart(3, '0')}VL`];
    }
    case 'SLI': {
      if (value === 'QSTN') {
        return ['?F'];
      }
      const input = INPUT_BY_CODE.get(value);
      return input ? [`${input.fn}FN`] : null;
    }
    case 'LMD': {
      if (value === 'QSTN') {
        return ['?S'];
      }
      const mode = MODE_BY_CODE.get(value);
      return mode ? [`${mode.sr[0]}SR`] : null;
    }
    default:
      return null;
  }
}

/**
 * A line the receiver sent → the ISCP message it means, `{ command, value }`,
 * or null for what has no ISCP meaning here (front display text, `R`, errors).
 * Two Pioneer-only answers keep their own name: `RGB` (an input's name, value
 * `fn` + name) and `RGD` (the model).
 * @param {string} line without its CR/LF
 */
export function fromPioneer(line) {
  let match = /^PWR(\d)$/.exec(line);
  if (match) {
    // 0 is on; 1 (and 2 on some models) is standby.
    return { command: 'PWR', value: match[1] === '0' ? '01' : '00' };
  }
  match = /^VOL(\d{3})$/.exec(line);
  if (match) {
    return { command: 'MVL', value: Number(match[1]).toString(16).toUpperCase().padStart(2, '0') };
  }
  match = /^MUT(\d)$/.exec(line);
  if (match) {
    // MUT0 is "muted".
    return { command: 'AMT', value: match[1] === '0' ? '01' : '00' };
  }
  match = /^FN(\d{2})$/.exec(line);
  if (match) {
    const input = INPUT_BY_FN.get(match[1]);
    return input ? { command: 'SLI', value: input.code } : null;
  }
  match = /^SR(\d{4})$/.exec(line);
  if (match) {
    const mode = MODE_BY_SR.get(match[1]);
    return mode ? { command: 'LMD', value: mode.code } : null;
  }
  match = /^RGB(\d{2})\d(.*)$/.exec(line);
  if (match) {
    return { command: 'RGB', value: `${match[1]}${match[2].trim()}` };
  }
  if (line.startsWith('RGD')) {
    return { command: 'RGD', value: parseModel(line.slice(3)) };
  }
  return null;
}

/**
 * The model in an `RGD` answer: `<006><VSX-528/KUXJ>` → `VSX-528`. Some
 * models answer the bare name.
 */
export function parseModel(text) {
  const brackets = [...String(text).matchAll(/<([^<>]*)>/g)].map((match) => match[1]);
  const raw = brackets.length > 0 ? brackets.at(-1) : String(text);
  return raw.split('/')[0].trim();
}

/** The question asking the name of an input (`?RGB19`). */
export function inputNameQuestion(fn) {
  return `?RGB${fn}`;
}

/**
 * The inputs a receiver confirmed (`RGB` answers: fn → name), in the order of
 * PIONEER_INPUTS, under the names the receiver gave.
 * @param {Map<string, string>} names
 */
export function inputsFromNames(names) {
  return PIONEER_INPUTS.filter((input) => names.has(input.fn)).map((input) => ({
    ...input,
    label: names.get(input.fn) || input.label,
  }));
}

/**
 * The id of a legacy Pioneer receiver. This protocol never tells its MAC
 * address: the address typed by the user is all there is (hence a fixed IP,
 * or a host name, for these receivers).
 */
export function pioneerId(host) {
  return `pioneer-${String(host)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')}`;
}
