import { CORS_HEADERS } from '../lib/constants.js';
import {
  jsonResponse,
  randomHex32,
  readJsonBodySafe,
  withCors,
} from '../lib/http.js';
import { checkKvRateLimit, rateLimitResponse } from '../lib/siteStatus.js';

// ============================================================
// Edge Neural TTS (Direct Microsoft Edge Read Aloud WebSocket)
// ============================================================
const EDGE_TTS_TRUSTED_CLIENT_TOKEN = '6A5AA1D4EAFF4E9FB37E23D68491D6F4';

const EDGE_TTS_CHROMIUM_FULL_VERSION = '155.0.4283.45';

const EDGE_TTS_CHROMIUM_MAJOR = '155';

const EDGE_TTS_SEC_MS_GEC_VERSION = `2-${EDGE_TTS_CHROMIUM_FULL_VERSION}`;

const EDGE_TTS_WIN_EPOCH = 11644473600;

const EDGE_TTS_MAX_TEXT_LEN = 2500;

const DEFAULT_AZURE_SPEECH_REGION = 'japaneast';

const LISTENING_TTS_MAX_SCRIPT_LEN = 20000;

const LISTENING_BREAK_DEFAULT_MS = 500;

const LISTENING_R2_PUBLIC_ORIGIN = 'https://cdn.iamjulies.id.vn';

const ACCENT_VOICE_PROFILES = {
  'en-US': {
    id: 'en-US',
    lang: 'en-US',
    narrator: 'en-US-AndrewNeural',
    male: 'en-US-GuyNeural',
    female: 'en-US-JennyNeural',
    maleAlt: 'en-US-ChristopherNeural',
    femaleAlt: 'en-US-AriaNeural',
  },
  'en-GB': {
    id: 'en-GB',
    lang: 'en-GB',
    narrator: 'en-GB-RyanNeural',
    male: 'en-GB-OliverNeural',
    female: 'en-GB-SoniaNeural',
    maleAlt: 'en-GB-ThomasNeural',
    femaleAlt: 'en-GB-LibbyNeural',
  },
  'vi-VN': {
    id: 'vi-VN',
    lang: 'vi-VN',
    narrator: 'vi-VN-NamMinhNeural',
    male: 'vi-VN-NamMinhNeural',
    female: 'vi-VN-HoaiMyNeural',
    maleAlt: 'vi-VN-NamMinhNeural',
    femaleAlt: 'vi-VN-HoaiMyNeural',
  },
};

const REGIONAL_VOICE_PAIRS = {
  au: {
    male: 'en-AU-WilliamNeural',
    female: 'en-AU-NatashaNeural',
    maleAlt: 'en-AU-WilliamNeural',
    femaleAlt: 'en-AU-NatashaNeural',
  },
  in: {
    male: 'en-IN-PrabhatNeural',
    female: 'en-IN-NeerjaNeural',
    maleAlt: 'en-IN-PrabhatNeural',
    femaleAlt: 'en-IN-NeerjaNeural',
  },
  ie: {
    male: 'en-IE-ConnorNeural',
    female: 'en-IE-EmilyNeural',
    maleAlt: 'en-IE-ConnorNeural',
    femaleAlt: 'en-IE-EmilyNeural',
  },
  ca: {
    male: 'en-CA-LiamNeural',
    female: 'en-CA-ClaraNeural',
    maleAlt: 'en-CA-LiamNeural',
    femaleAlt: 'en-CA-ClaraNeural',
  },
  us: {
    male: 'en-US-GuyNeural',
    female: 'en-US-JennyNeural',
    maleAlt: 'en-US-ChristopherNeural',
    femaleAlt: 'en-US-AriaNeural',
  },
  gb: {
    male: 'en-GB-OliverNeural',
    female: 'en-GB-SoniaNeural',
    maleAlt: 'en-GB-ThomasNeural',
    femaleAlt: 'en-GB-LibbyNeural',
  },
};

const KNOWN_FEMALE_SPEAKER_RE =
  /^(?:woman(?:\s*\d+)?|female(?:\s+speaker|\s*\d+)?|girl(?:\s*\d+)?|lady|grandma|grandmother|granny|(?:mrs|ms|miss)\.?(?:\s+\w+)?|mother|mom|mum|wife|sister|daughter|waitress|actress|nurse|hostess|speaker\s*b|person\s*b|b|speaker\s*2|2|anna|mary|sarah|emma|lisa|jane|kate|amy|claire|sophie|emily|linda|susan|helen|rachel|julia|jenny|sonia|aria|libby|maisie|ana|natasha|neerja|clara|hoai\s*my)$/i;

const KNOWN_MALE_SPEAKER_RE =
  /^(?:man(?:\s*\d+)?|male(?:\s+speaker|\s*\d+)?|boy(?:\s*\d+)?|gentleman|grandpa|grandfather|granddad|mr\.?(?:\s+\w+)?|father|dad|husband|brother|son|waiter|actor|speaker\s*a|person\s*a|a|speaker\s*1|1|john|david|tom|mark|paul|peter|mike|michael|james|robert|daniel|chris|alex|ben|sam|jack|ryan|guy|andrew|thomas|oliver|roger|william|prabhat|connor|liam|nam\s*minh)$/i;

const CORE_DIALOGUE_TAG_RE =
  /\b(?:man\d*|woman\d*|male\d*|female\d*|boy\d*|girl\d*|child(?:ren)?|kid\d*|elderly|senior|grandpa|grandfather|granddad|grandma|grandmother|granny|australian?|aussie|indian?|american|irish|canadian?|british|speaker\s*[a-d1-4]|person\s*[a-d1-4]|narrator|announcer|interviewer|interviewee|host|guest|student\d*|teacher|professor|customer|clerk|receptionist|doctor|patient|guide|caller|operator)\b/i;

const FEMALE_TOKEN_RE =
  /\b(?:woman\d*|female\d*|girl\d*|lady|grandma|grandmother|granny|mrs|ms|miss|mother|mom|mum|wife|sister|daughter|waitress|actress|nurse|hostess|speaker\s*[b2]|person\s*b|natasha|neerja|emily|clara|jenny|sonia|aria|libby|maisie|ana|anna|mary|sarah|emma|lisa|jane|kate|amy|claire|sophie|linda|susan|helen|rachel|julia|hoai\s*my)\b/i;

const MALE_TOKEN_RE =
  /\b(?:man\d*|male\d*|boy\d*|gentleman|grandpa|grandfather|granddad|mr|father|dad|husband|brother|son|waiter|actor|speaker\s*[a1]|person\s*a|william|prabhat|connor|liam|guy|andrew|oliver|thomas|ryan|roger|john|david|tom|mark|paul|peter|mike|michael|james|robert|daniel|chris|alex|ben|sam|jack|nam\s*minh)\b/i;

const CHILD_ROLE_RE = /\b(?:child(?:ren)?|kid\d*|boy\d*|girl\d*|little\s+(?:boy|girl))\b/i;
const ELDERLY_ROLE_RE =
  /\b(?:elderly|senior|old\s+(?:man|woman|lady|gentleman|person)|grandpa|grandfather|granddad|grandma|grandmother|granny|retiree|pensioner)\b/i;

const NARRATOR_SPEAKER_RE = /^(?:narrator|announcer|directions?|intro|introduction|hướng\s*dẫn)$/i;

const SPEAKER_LINE_RE =
  /^\s*(?:[-*•]\s*)?(?:\*\*|__)?(?:\[\s*)?([A-Za-zÀ-ỹ][A-Za-zÀ-ỹ0-9 ._()-]{0,42}?)(?:\s*\])?(?:\*\*|__)?\s*[:：]\s*(.+)$/;

const BRACKET_SPEAKER_NO_COLON_RE =
  /^\s*(?:[-*•]\s*)?\[\s*([A-Za-zÀ-ỹ][A-Za-zÀ-ỹ0-9 ._()-]{0,42}?)\s*\]\s+(.+)$/;

const EDGE_SHA256_INITIAL = [
  0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
  0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
];

const EDGE_SHA256_STATE = [
  0xfd9fbea2, 0x91243ce7, 0xbe499094, 0xcd2e1e0a,
  0x6c006f49, 0x04bd35ab, 0xfeb0a7e4, 0x03effbd2,
];

const EDGE_SHA256_SCHEDULE = [
  0xeb24bf9e, 0x1558691f, 0xa0c09ee2, 0x0cfa32ba,
  0xa622ee8c, 0xd1dd9491, 0xc0dd25a0, 0xf9e70ab6,
  0xf0c31573, 0x7058ce4e, 0x7188e606, 0x00e5ab33,
  0xd258b060, 0x72766564,
];

const EDGE_SHA256_ROUND_CONSTANTS = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5,
  0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
  0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc,
  0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7,
  0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
  0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3,
  0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5,
  0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
  0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

const EDGE_SHA256_ADJUSTMENT = 0xc9dc06a7;

const EDGE_SHA256_BLOCK_CONSTANTS = [
  ...EDGE_SHA256_ROUND_CONSTANTS.slice(0, 14),
  EDGE_SHA256_ADJUSTMENT,
  ...EDGE_SHA256_ROUND_CONSTANTS.slice(15),
];

const EDGE_SHA256_SIGMA0_ADJ = 0x059c0b80;

const EDGE_SHA256_SIGMA1_ADJ = 0x000b92c0;

const EDGE_CS64_COEFFICIENTS = [
  [0xe82e91b1, 0xb32700d0],
  [0x44de24c6, 0x88dff51d],
  [0x3beb65bc, 0x29514038],
  [0xc89c5933, 0xb328cbdf],
  [0x8d1ec211, 0xd405b4d5],
  [0x314ef5d5, 0x26e55f3c],
  [0xe92491b1, 0x607801c6],
  [0xf0a5b9d5, 0x82b2c1fb],
  [0x06064cf3, 0xfa51a3da],
  [0xda79fa60, 0x207cc464],
  [0xbed20560, 0x3c3c74f3],
  [0x89f9c9f8, 0xd2d14b61],
  [0x35fa38c6, 0xbb04a2c1],
  [0xcb49e3c6, 0xc5626167],
];

const EDGE_CS64_FACTOR = 0x82893933;

const EDGE_CS64_ADJ0 = 0xf2f90b1a;

const EDGE_CS64_ADJ1 = 0x0b1a0000;

let edgeTtsClockSkewSeconds = 0;

function edgeRotr(val, bits) {
  return ((val >>> bits) | (val << (32 - bits))) >>> 0;
}

function edgeRol16(val) {
  return ((val << 16) | (val >>> 16)) >>> 0;
}

function edgeSigma0(val) {
  return (edgeRotr(val, 7) ^ edgeRotr(val, 18) ^ (val >>> 3)) >>> 0;
}

function edgeSigma1(val) {
  return (edgeRotr(val, 17) ^ edgeRotr(val, 19) ^ (val >>> 10)) >>> 0;
}

function edgeSha256Rounds(state, words, firstRound = 0) {
  let [a, b, c, d, e, f, g, h] = state;
  const constants = firstRound === 14 ? EDGE_SHA256_BLOCK_CONSTANTS : EDGE_SHA256_ROUND_CONSTANTS;
  for (let i = firstRound; i < 64; i += 1) {
    const s1 = (edgeRotr(e, 6) ^ edgeRotr(e, 11) ^ edgeRotr(e, 25)) >>> 0;
    const ch = ((e & f) ^ ((~e) & g)) >>> 0;
    const t1 = (h + s1 + ch + constants[i] + words[i]) >>> 0;
    const s0 = (edgeRotr(a, 2) ^ edgeRotr(a, 13) ^ edgeRotr(a, 22)) >>> 0;
    const maj = ((a & b) ^ (a & c) ^ (b & c)) >>> 0;
    const t2 = (s0 + maj) >>> 0;
    h = g;
    g = f;
    f = e;
    e = (d + t1) >>> 0;
    d = c;
    c = b;
    b = a;
    a = (t1 + t2) >>> 0;
  }
  return [a, b, c, d, e, f, g, h];
}

function edgeExpandSha256Schedule(words, firstWord = 16) {
  for (let i = firstWord; i < 64; i += 1) {
    words[i] = (
      edgeSigma1(words[i - 2]) +
      words[i - 7] +
      edgeSigma0(words[i - 15]) +
      words[i - 16]
    ) >>> 0;
  }
}

function edgeSha256Init(data7) {
  const words = new Array(64).fill(0);
  words[14] = ((data7[0] << 16) | (data7[1] << 8) | data7[2]) >>> 0;
  words[15] = ((data7[3] << 24) | (data7[4] << 16) | (data7[5] << 8) | data7[6]) >>> 0;
  for (let i = 16; i < 30; i += 1) {
    let val = EDGE_SHA256_SCHEDULE[i - 16];
    if (i - 2 >= 14) {
      val = (val + (i === 16 ? (edgeSigma1(words[i - 2]) ^ EDGE_SHA256_SIGMA1_ADJ) : edgeSigma1(words[i - 2]))) >>> 0;
    }
    if (i - 7 >= 14) {
      val = (val + words[i - 7]) >>> 0;
    }
    if (i - 15 >= 14) {
      val = (val + (i === 29 ? (edgeSigma0(words[i - 15]) ^ EDGE_SHA256_SIGMA0_ADJ) : edgeSigma0(words[i - 15]))) >>> 0;
    }
    words[i] = val >>> 0;
  }
  words[30] = (
    edgeSigma1(words[28]) +
    words[23] +
    edgeSigma0(words[15]) +
    words[14] +
    EDGE_SHA256_ADJUSTMENT -
    EDGE_SHA256_ROUND_CONSTANTS[14]
  ) >>> 0;
  edgeExpandSha256Schedule(words, 31);
  const working = edgeSha256Rounds(EDGE_SHA256_STATE, words, 14);
  return EDGE_SHA256_INITIAL.map((x, idx) => (x + working[idx]) >>> 0);
}

function edgeCustomSha256Digest(data) {
  const length = 57 + data.length;
  const padZeroCount = (55 - (length % 64) + 64) % 64;
  const tailLen = data.length - 7;
  const padded = new Uint8Array(tailLen + 1 + padZeroCount + 8);
  padded.set(data.subarray(7), 0);
  padded[tailLen] = 0x80;
  const view = new DataView(padded.buffer);
  view.setBigUint64(padded.length - 8, BigInt(length) * 8n, false);

  let state = edgeSha256Init(data.subarray(0, 7));
  for (let off = 0; off < padded.length; off += 64) {
    const words = new Array(64).fill(0);
    for (let j = 0; j < 16; j += 1) {
      words[j] = view.getUint32(off + j * 4, false);
    }
    edgeExpandSha256Schedule(words, 16);
    const working = edgeSha256Rounds(state, words, 0);
    state = state.map((x, idx) => (x + working[idx]) >>> 0);
  }
  const out = new Uint8Array(32);
  const outView = new DataView(out.buffer);
  for (let i = 0; i < 8; i += 1) outView.setUint32(i * 4, state[i], false);
  return out;
}

function edgeWordsLe4Even(bytes) {
  const padLen = (4 - (bytes.length % 4)) % 4;
  const total = bytes.length + padLen;
  const buf = new Uint8Array(total);
  buf.set(bytes);
  const view = new DataView(buf.buffer);
  const words = [];
  for (let i = 0; i < total; i += 4) words.push(view.getUint32(i, true));
  if (words.length % 2 === 1) words.push(0);
  return words;
}

function edgeCs64Digest(data, digestBytes) {
  const dView = new DataView(digestBytes.buffer, digestBytes.byteOffset, digestBytes.byteLength);
  const keyA = (dView.getUint32(0, true) | 1) >>> 0;
  const keyB = (dView.getUint32(4, true) | 1) >>> 0;
  const factorA = Math.imul(keyA, EDGE_CS64_FACTOR) >>> 0;
  const factorB = Math.imul(keyB, EDGE_CS64_FACTOR) >>> 0;
  const terms = [];
  const offsets = [];
  for (let i = 0; i < EDGE_CS64_COEFFICIENTS.length; i += 1) {
    const [coef, off] = EDGE_CS64_COEFFICIENTS[i];
    terms.push(Math.imul(coef, i % 2 === 0 ? factorA : factorB) >>> 0);
    offsets.push(off >>> 0);
  }
  const withZero = new Uint8Array(1 + data.length);
  withZero[0] = 0;
  withZero.set(data, 1);
  const wList = edgeWordsLe4Even(withZero);
  for (let i = 0; i < wList.length; i += 1) {
    const w = wList[i];
    let term = Math.imul(w, i % 2 === 0 ? keyA : keyB) >>> 0;
    let offset = Math.imul(edgeRol16(w), i % 2 === 0 ? 0xef0569fb : 0xc31713db) >>> 0;
    if (i === 0) {
      term = (term + (Math.imul(EDGE_CS64_ADJ0, factorA) >>> 0)) >>> 0;
      offset = (offset + EDGE_CS64_ADJ1) >>> 0;
    }
    terms.push(term);
    offsets.push(offset);
  }
  let swapAcc = 0;
  let swapLast = 0;
  let state = 0;
  let acc = 0;
  for (let i = 0; i < terms.length; i += 2) {
    const x = terms[i];
    const y = terms[i + 1];
    let t = edgeRol16((offsets[i] + x) >>> 0);
    let q = Math.imul(t, 0x76f50f34) >>> 0;
    swapAcc = (swapAcc + ((Math.imul(edgeRol16(q), 0xc3efea97) + q) >>> 0)) >>> 0;
    t = edgeRol16((offsets[i + 1] + y) >>> 0);
    q = Math.imul(t, 0x1881ce3c) >>> 0;
    swapLast = (Math.imul(edgeRol16(q), 0x35bd1ec9) + q) >>> 0;
    swapAcc = (swapAcc + swapLast) >>> 0;

    state = (Math.imul(state, keyA) + x) >>> 0;
    state = Math.imul(edgeRol16(state), 0xcf98b111) >>> 0;
    state = Math.imul(edgeRol16(state), 0x87085b9f) >>> 0;
    state = Math.imul(edgeRol16(state), 0x12ceb96d) >>> 0;
    state = Math.imul(edgeRol16(state), 0x257e1d83) >>> 0;
    acc = (acc + state) >>> 0;
    t = (Math.imul(state, keyB) + y) >>> 0;
    t = Math.imul(edgeRol16(t), 0xa27416f5) >>> 0;
    t = Math.imul(edgeRol16(t), 0xd38396ff) >>> 0;
    state = Math.imul(edgeRol16(Math.imul(edgeRol16(t), 0x7c932b89) >>> 0), 0xbfa49f69) >>> 0;
    acc = (acc + state) >>> 0;
  }
  return [(swapLast ^ state) >>> 0, (swapAcc ^ acc) >>> 0];
}

function generateEdgeSecMsGecV2() {
  let ticks = Date.now() / 1000 + edgeTtsClockSkewSeconds + EDGE_TTS_WIN_EPOCH;
  ticks -= ticks % 300;
  const ticks100ns = Math.round(ticks * 1e7);
  const str = `${ticks100ns}${EDGE_TTS_TRUSTED_CLIENT_TOKEN}`;
  const data = new TextEncoder().encode(str);
  const digest = edgeCustomSha256Digest(data);
  const [c0, c1] = edgeCs64Digest(data, digest);
  const cs64Buf = new Uint8Array(8);
  new DataView(cs64Buf.buffer).setUint32(0, c0, true);
  new DataView(cs64Buf.buffer).setUint32(4, c1, true);
  const toHex = (arr) => Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
  return `${toHex(cs64Buf)}-${toHex(digest)}`;
}

function formatEdgeTimestamp(date = new Date()) {
  const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const pad2 = (n) => String(n).padStart(2, '0');
  return (
    `${days[date.getUTCDay()]} ${months[date.getUTCMonth()]} ${pad2(date.getUTCDate())} ` +
    `${date.getUTCFullYear()} ${pad2(date.getUTCHours())}:${pad2(date.getUTCMinutes())}:${pad2(date.getUTCSeconds())} ` +
    'GMT+0000 (Coordinated Universal Time)'
  );
}

function normalizeEdgeVoiceName(rawVoice) {
  const v = String(rawVoice || 'vi-VN-HoaiMyNeural').trim();
  if (/^Microsoft Server Speech Text to Speech Voice \(.+,.+\)$/.test(v)) return v;
  const match = v.match(/^([a-z]{2,}(?:-[A-Z][a-z]{3})?)-([A-Z]{2,})-(.+Neural)$/);
  if (match) {
    let region = match[2];
    let name = match[3];
    const dashIdx = name.indexOf('-');
    if (dashIdx !== -1) {
      region = `${region}-${name.slice(0, dashIdx)}`;
      name = name.slice(dashIdx + 1);
    }
    return `Microsoft Server Speech Text to Speech Voice (${match[1]}-${region}, ${name})`;
  }
  return 'Microsoft Server Speech Text to Speech Voice (vi-VN, HoaiMyNeural)';
}

function sanitizeEdgeTtsText(rawText, lang = 'vi-VN') {
  const ampWord = String(lang || '').toLowerCase().startsWith('en') ? ' and ' : ' và ';
  return String(rawText || '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ')
    .replace(/&/g, ampWord)
    .replace(/[<>]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

const PAUSE_MARKER_RE = /(?:\[|\()\s*pause\s+(\d+(?:\.\d+)?)\s*(ms|s|sec|secs|seconds?)?\s*(?:\]|\))/gi;
const SPELL_MARKER_RE =
  /\[\s*[sS][pP][eE][lL][lL]\s*:\s*([^\]]+?)\s*\]|\b([A-Z](?:-[A-Z0-9]){2,})\b/g;

function normalizeSpelledChars(raw) {
  return String(raw || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
}

function stripPauseMarkers(rawText) {
  SPELL_MARKER_RE.lastIndex = 0;
  return String(rawText || '')
    .replace(PAUSE_MARKER_RE, ' ')
    .replace(SPELL_MARKER_RE, (_, tagged, hyphenated) => {
      const chars = normalizeSpelledChars(tagged || hyphenated);
      return chars ? ` ${chars.split('').join(' ')} ` : ' ';
    })
    .replace(/\s+/g, ' ')
    .trim();
}

function renderPauseBreaksXml(totalMs) {
  const clamped = Math.max(100, Math.min(25000, Math.round(Number(totalMs) || 0)));
  if (clamped <= 0) return '';
  let rem = clamped;
  let out = '';
  while (rem > 0) {
    const chunk = Math.min(5000, rem);
    out += `<break time='${chunk}ms'/>`;
    rem -= chunk;
  }
  return out;
}

function renderPlainSegmentWithSpellingToSsml(segment, lang = 'en-GB') {
  const str = String(segment || '');
  SPELL_MARKER_RE.lastIndex = 0;
  let lastIdx = 0;
  let out = '';
  let match;

  while ((match = SPELL_MARKER_RE.exec(str)) !== null) {
    if (match.index > lastIdx) {
      const plain = sanitizeEdgeTtsText(str.slice(lastIdx, match.index), lang);
      if (plain) {
        out += out && !out.endsWith(' ') && !out.endsWith('>') ? ` ${plain}` : plain;
      }
    }
    const chars = normalizeSpelledChars(match[1] || match[2]);
    if (chars) {
      if (out && !out.endsWith(' ') && !out.endsWith('>')) out += ' ';
      out += `<say-as interpret-as='characters'>${chars}</say-as>`;
    }
    lastIdx = match.index + match[0].length;
  }

  if (lastIdx < str.length) {
    const tail = sanitizeEdgeTtsText(str.slice(lastIdx), lang);
    if (tail) {
      out += out && !out.endsWith(' ') && !out.endsWith('>') ? ` ${tail}` : tail;
    }
  }

  return out;
}

function renderTextWithPausesToSsml(rawText, lang = 'en-GB') {
  const str = String(rawText || '');
  PAUSE_MARKER_RE.lastIndex = 0;
  let lastIdx = 0;
  let out = '';
  let match;
  let hasContent = false;

  while ((match = PAUSE_MARKER_RE.exec(str)) !== null) {
    if (match.index > lastIdx) {
      const spoken = renderPlainSegmentWithSpellingToSsml(str.slice(lastIdx, match.index), lang);
      if (spoken) {
        out += spoken;
        hasContent = true;
      }
    }
    const rawNum = Number(match[1]);
    const unit = (match[2] || 's').toLowerCase();
    const ms = unit === 'ms' ? rawNum : rawNum * 1000;
    const breaks = renderPauseBreaksXml(ms);
    if (breaks) {
      out += breaks;
      hasContent = true;
    }
    lastIdx = match.index + match[0].length;
  }

  if (lastIdx < str.length) {
    const tail = renderPlainSegmentWithSpellingToSsml(str.slice(lastIdx), lang);
    if (tail) {
      out += tail;
      hasContent = true;
    }
  }

  return hasContent ? out : '';
}

function resolveTtsLang(rawVoice) {
  const raw = String(rawVoice || '').trim();
  const prefixMatch = raw.match(/^([a-z]{2}-[A-Z]{2})-/);
  if (prefixMatch?.[1]) return prefixMatch[1];
  const parenMatch = raw.match(/\(([a-z]{2}-[A-Z]{2}),/);
  if (parenMatch?.[1]) return parenMatch[1];
  const lower = raw.toLowerCase();
  if (lower.startsWith('en-gb') || lower.includes('british') || lower === 'uk') return 'en-GB';
  if (lower.startsWith('en')) return 'en-US';
  if (lower.startsWith('vi')) return 'vi-VN';
  return 'vi-VN';
}

function normalizeTtsRate(rawRate) {
  if (typeof rawRate === 'number' && Number.isFinite(rawRate)) {
    const pct = Math.max(-50, Math.min(100, Math.round((rawRate - 1) * 100)));
    return `${pct >= 0 ? '+' : ''}${pct}%`;
  }
  const s = String(rawRate ?? '').trim().toLowerCase();
  if (!s || s === 'normal' || s === 'medium') return '+0%';
  if (s === 'x-slow') return '-30%';
  if (s === 'slow') return '-15%';
  if (s === 'fast') return '+15%';
  if (s === 'x-fast') return '+30%';
  const pctMatch = s.match(/^([+-]?\d+(?:\.\d+)?)\s*%$/);
  if (pctMatch) {
    const pct = Math.max(-50, Math.min(100, Math.round(Number(pctMatch[1]))));
    return `${pct >= 0 ? '+' : ''}${pct}%`;
  }
  const numVal = Number(s);
  if (Number.isFinite(numVal) && numVal >= 0.5 && numVal <= 2.0) {
    const pct = Math.max(-50, Math.min(100, Math.round((numVal - 1) * 100)));
    return `${pct >= 0 ? '+' : ''}${pct}%`;
  }
  return '+0%';
}

function resolveAccentProfile(rawAccent, rawVoice, fallbackAccent = 'vi-VN') {
  const acc = String(rawAccent || '').trim().toLowerCase();
  if (acc === 'en-gb' || acc === 'gb' || acc === 'uk' || acc === 'british' || acc === 'en_gb') {
    return ACCENT_VOICE_PROFILES['en-GB'];
  }
  if (
    acc === 'en-us' ||
    acc === 'us' ||
    acc === 'american' ||
    acc === 'en_us' ||
    acc === 'en'
  ) {
    return ACCENT_VOICE_PROFILES['en-US'];
  }
  if (acc === 'vi-vn' || acc === 'vi' || acc === 'vietnamese') {
    return ACCENT_VOICE_PROFILES['vi-VN'];
  }
  const voiceLang = resolveTtsLang(rawVoice);
  if (rawVoice && ACCENT_VOICE_PROFILES[voiceLang]) {
    return ACCENT_VOICE_PROFILES[voiceLang];
  }
  return ACCENT_VOICE_PROFILES[fallbackAccent] || ACCENT_VOICE_PROFILES['en-US'];
}

function resolveShortVoiceForOption(rawVoice, accentProfile) {
  const trimmed = String(rawVoice || '').trim();
  if (!trimmed) return accentProfile.female;
  const lower = trimmed.toLowerCase();
  if (lower === 'male' || lower === 'nam') return accentProfile.male;
  if (lower === 'female' || lower === 'nu' || lower === 'nữ') return accentProfile.female;
  return normalizeShortVoiceName(trimmed);
}

function parseDialogueTurns(
  rawScript,
  { accentProfile, primaryVoice, maleVoice, femaleVoice, splitParagraphs = false } = {},
) {
  const profile = accentProfile || ACCENT_VOICE_PROFILES['en-US'];
  const mVoice = resolveShortVoiceForOption(maleVoice || profile.male, profile);
  const fVoice = resolveShortVoiceForOption(femaleVoice || profile.female, profile);
  const pVoice = resolveShortVoiceForOption(primaryVoice || fVoice, profile);
  const mAltVoice = profile.maleAlt || mVoice;
  const fAltVoice = profile.femaleAlt || fVoice;

  const lines = String(rawScript || '').replace(/\r\n/g, '\n').split('\n');
  const parsedLines = lines.map((line) => {
    const trimmed = line.trim();
    if (!trimmed) return { empty: true, text: '' };
    const match = trimmed.match(SPEAKER_LINE_RE) || trimmed.match(BRACKET_SPEAKER_NO_COLON_RE);
    if (match) {
      const label = match[1].replace(/\s+/g, ' ').trim();
      const spoken = match[2].trim();
      const wordCount = label.split(/\s+/).length;
      if (
        label &&
        spoken &&
        wordCount <= 4 &&
        !/^(?:https?|mailto|ftp)$/i.test(label) &&
        !/^pause\s+\d/i.test(label) &&
        !/[{}]/.test(label)
      ) {
        return { empty: false, label, spoken, raw: trimmed };
      }
    }
    return { empty: false, label: null, spoken: trimmed, raw: trimmed };
  });

  const matchedLabels = parsedLines.filter((l) => l.label).map((l) => l.label);
  const distinctLabels = new Set(matchedLabels.map((l) => l.toLowerCase()));
  const hasCoreTag = matchedLabels.some((l) => CORE_DIALOGUE_TAG_RE.test(l));
  const isDialogue = matchedLabels.length > 0 && (hasCoreTag || distinctLabels.size >= 2);

  if (!isDialogue) {
    if (splitParagraphs) {
      const paragraphs = String(rawScript || '')
        .replace(/\r\n/g, '\n')
        .split(/\n{2,}/)
        .map((p) => p.replace(/\s+/g, ' ').trim())
        .filter(Boolean);
      if (paragraphs.length > 1) {
        return {
          isDialogue: false,
          turns: paragraphs.map((p) => ({ speaker: null, voice: pVoice, text: p })),
          speakers: [],
        };
      }
    }
    const flatText = String(rawScript || '').replace(/\s+/g, ' ').trim();
    return {
      isDialogue: false,
      turns: flatText ? [{ speaker: null, voice: pVoice, text: flatText }] : [],
      speakers: [],
    };
  }

  const speakerCastMap = new Map();
  const usedVoices = new Set();
  const neutralRotation = [mVoice, fVoice, mAltVoice, fAltVoice];
  let neutralCursor = 0;

  const detectRegionCode = (cleanLabel) => {
    if (/\b(?:australian?|aussie|australia|sydney|melbourne)\b/i.test(cleanLabel)) return 'au';
    if (/\b(?:indian?|india|mumbai|delhi|bangalore)\b/i.test(cleanLabel)) return 'in';
    if (/\b(?:irish|ireland|dublin)\b/i.test(cleanLabel)) return 'ie';
    if (/\b(?:canadian?|canada|toronto|vancouver)\b/i.test(cleanLabel)) return 'ca';
    if (/\b(?:american?|usa|us|new\s*york|california)\b/i.test(cleanLabel)) return 'us';
    if (/\b(?:british|uk|english|england|london)\b/i.test(cleanLabel)) return 'gb';
    return null;
  };

  const pickCastForSpeaker = (label) => {
    const key = label.toLowerCase();
    if (speakerCastMap.has(key)) return speakerCastMap.get(key);

    if (NARRATOR_SPEAKER_RE.test(label)) {
      const cast = {
        voice: profile.narrator || pVoice,
        rateFactor: null,
        pitch: null,
      };
      speakerCastMap.set(key, cast);
      return cast;
    }

    const region = detectRegionCode(label);
    const hasFemale = FEMALE_TOKEN_RE.test(label);
    const hasMale = MALE_TOKEN_RE.test(label);
    const isBoy = /\b(?:boy\d*|little\s+boy)\b/i.test(label);
    const isChild = CHILD_ROLE_RE.test(label);
    const isElderly = ELDERLY_ROLE_RE.test(label);

    let voice = '';
    let rateFactor = null;
    let pitch = null;

    if (isChild) {
      if (region && region !== 'us' && region !== 'gb' && REGIONAL_VOICE_PAIRS[region]) {
        const pair = REGIONAL_VOICE_PAIRS[region];
        voice = hasMale && !hasFemale ? pair.male : pair.female;
        pitch = isBoy || hasMale ? '+18%' : '+10%';
      } else if (region === 'us' || (!region && profile.id === 'en-US')) {
        voice = 'en-US-AnaNeural';
        if (isBoy) pitch = '+8%';
      } else {
        voice = 'en-GB-MaisieNeural';
        if (isBoy) pitch = '+8%';
      }
    } else if (isElderly) {
      rateFactor = 0.88;
      pitch = '-12%';
      if (region && region !== 'us' && region !== 'gb' && REGIONAL_VOICE_PAIRS[region]) {
        const pair = REGIONAL_VOICE_PAIRS[region];
        voice = hasFemale && !hasMale ? pair.female : pair.male;
      } else if (hasFemale && !hasMale) {
        voice = 'en-GB-LibbyNeural';
      } else if (region === 'us' || (!region && profile.id === 'en-US')) {
        voice = !usedVoices.has('en-US-RogerNeural') ? 'en-US-RogerNeural' : 'en-GB-ThomasNeural';
      } else {
        voice = !usedVoices.has('en-GB-ThomasNeural') ? 'en-GB-ThomasNeural' : 'en-US-RogerNeural';
      }
    } else if (region && REGIONAL_VOICE_PAIRS[region]) {
      const pair = REGIONAL_VOICE_PAIRS[region];
      if (hasFemale && !hasMale) {
        voice = !usedVoices.has(pair.female) ? pair.female : pair.femaleAlt;
      } else if (hasMale && !hasFemale) {
        voice = !usedVoices.has(pair.male) ? pair.male : pair.maleAlt;
      } else {
        voice = !usedVoices.has(pair.female)
          ? pair.female
          : !usedVoices.has(pair.male)
            ? pair.male
            : pair.femaleAlt;
      }
    } else if (KNOWN_FEMALE_SPEAKER_RE.test(label) || (hasFemale && !hasMale)) {
      voice =
        !usedVoices.has(fVoice) || /^(?:woman|female|speaker\s*b|b|speaker\s*2|2)$/i.test(label)
          ? fVoice
          : fAltVoice;
    } else if (KNOWN_MALE_SPEAKER_RE.test(label) || (hasMale && !hasFemale)) {
      voice =
        !usedVoices.has(mVoice) || /^(?:man|male|speaker\s*a|a|speaker\s*1|1)$/i.test(label)
          ? mVoice
          : mAltVoice;
    } else {
      const unused = neutralRotation.find((v) => !usedVoices.has(v));
      voice = unused || neutralRotation[neutralCursor % neutralRotation.length];
      neutralCursor += 1;
    }

    const cast = { voice, rateFactor, pitch };
    speakerCastMap.set(key, cast);
    usedVoices.add(voice);
    return cast;
  };

  const turns = [];
  for (const item of parsedLines) {
    if (item.empty) continue;
    if (item.label) {
      const cast = pickCastForSpeaker(item.label);
      turns.push({
        speaker: item.label,
        voice: cast.voice,
        text: item.spoken,
        ...(cast.rateFactor ? { rateFactor: cast.rateFactor } : {}),
        ...(cast.pitch ? { pitch: cast.pitch } : {}),
      });
    } else if (turns.length > 0) {
      turns[turns.length - 1].text = `${turns[turns.length - 1].text} ${item.spoken}`.trim();
    } else {
      turns.push({ speaker: 'Narrator', voice: pVoice, text: item.spoken });
    }
  }

  return {
    isDialogue: turns.some((t) => Boolean(t.speaker)),
    turns,
    speakers: Array.from(speakerCastMap.entries()).map(([name, cast]) => ({
      name,
      voice: cast.voice,
      ...(cast.rateFactor ? { rateFactor: cast.rateFactor } : {}),
      ...(cast.pitch ? { pitch: cast.pitch } : {}),
    })),
  };
}

function computeTurnProsodyRate(baseRate, rateFactor) {
  if (!rateFactor || !Number.isFinite(rateFactor) || rateFactor === 1) {
    return baseRate;
  }
  const pctMatch = String(baseRate || '+0%').match(/^([+-]?\d+(?:\.\d+)?)%$/);
  const basePct = pctMatch ? Number(pctMatch[1]) : 0;
  const baseMult = Math.max(0.5, 1 + basePct / 100);
  const combined = Math.max(0.5, Math.min(2.0, baseMult * rateFactor));
  return combined.toFixed(2).replace(/\.?0+$/, '');
}

function buildAzureSsmlBatches({ turns, xmlLang, rate, breakMs = LISTENING_BREAK_DEFAULT_MS }) {
  const safeRate = normalizeTtsRate(rate);
  const safeBreakMs = Math.min(2000, Math.max(150, Math.round(Number(breakMs) || LISTENING_BREAK_DEFAULT_MS)));
  const cleanTurns = (turns || [])
    .map((t) => {
      const shortVoice = normalizeShortVoiceName(t.voice);
      const turnLang = resolveTtsLang(shortVoice) || xmlLang || 'en-US';
      const innerSsml = renderTextWithPausesToSsml(t.text, turnLang);
      if (!innerSsml) return null;
      return {
        voice: shortVoice,
        lang: turnLang,
        innerSsml,
        rateFactor: t.rateFactor || null,
        pitch: t.pitch || null,
      };
    })
    .filter(Boolean);

  if (cleanTurns.length === 0) return [];

  const batches = [];
  let current = [];
  let currentChars = 0;

  for (let i = 0; i < cleanTurns.length; i += 1) {
    const t = cleanTurns[i];
    const hasNext = i < cleanTurns.length - 1;
    const entry = { ...t, hasNext };
    if (
      current.length > 0 &&
      (current.length >= 35 || currentChars + t.innerSsml.length > 3400)
    ) {
      batches.push(current);
      current = [];
      currentChars = 0;
    }
    current.push(entry);
    currentChars += t.innerSsml.length;
  }
  if (current.length > 0) batches.push(current);

  const rootLang = xmlLang || cleanTurns[0].lang || 'en-US';
  return batches.map((batch) => {
    const inner = batch
      .map((t) => {
        const breakTag = t.hasNext ? `<break time='${safeBreakMs}ms'/>` : '';
        const turnRate = computeTurnProsodyRate(safeRate, t.rateFactor);
        const pitchAttr = t.pitch ? ` pitch='${t.pitch}'` : '';
        return (
          `<voice name='${t.voice}'>` +
          `<prosody rate='${turnRate}'${pitchAttr}>${t.innerSsml}</prosody>` +
          `${breakTag}</voice>`
        );
      })
      .join('');
    return `<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='${rootLang}'>${inner}</speak>`;
  });
}

function stripMp3Tags(bytes, stripLeadingId3 = true) {
  if (!bytes || bytes.byteLength === 0) return bytes;
  let start = 0;
  let end = bytes.byteLength;

  if (
    stripLeadingId3 &&
    end >= 10 &&
    bytes[0] === 0x49 &&
    bytes[1] === 0x44 &&
    bytes[2] === 0x33
  ) {
    const size =
      ((bytes[6] & 0x7f) << 21) |
      ((bytes[7] & 0x7f) << 14) |
      ((bytes[8] & 0x7f) << 7) |
      (bytes[9] & 0x7f);
    const id3End = 10 + size;
    if (id3End < end) {
      start = id3End;
    }
  }

  if (
    end - start > 128 &&
    bytes[end - 128] === 0x54 &&
    bytes[end - 127] === 0x41 &&
    bytes[end - 126] === 0x47
  ) {
    end -= 128;
  }

  return start === 0 && end === bytes.byteLength ? bytes : bytes.subarray(start, end);
}

function concatMp3Buffers(arrays) {
  const cleaned = (arrays || [])
    .map((arr, idx) => stripMp3Tags(arr, idx > 0))
    .filter((arr) => arr && arr.byteLength > 0);
  return concatUint8Arrays(cleaned);
}

function concatUint8Arrays(arrays) {
  const valid = (arrays || []).filter((a) => a && a.byteLength > 0);
  const totalBytes = valid.reduce((sum, a) => sum + a.byteLength, 0);
  const out = new Uint8Array(totalBytes);
  let offset = 0;
  for (const arr of valid) {
    out.set(arr, offset);
    offset += arr.byteLength;
  }
  return out;
}

function normalizeShortVoiceName(rawVoice) {
  const v = String(rawVoice || 'vi-VN-HoaiMyNeural').trim();
  const longMatch = v.match(/\(([a-z]{2}-[A-Z]{2}),\s*([^)]+)\)/);
  if (longMatch?.[1] && longMatch?.[2]) {
    return `${longMatch[1]}-${longMatch[2].trim()}`;
  }
  return v || 'vi-VN-HoaiMyNeural';
}

async function synthesizeEdgeTtsViaWebSocket({ text, voice, rate, timeoutMs = 14000 }) {
  const ssmlVoice = normalizeEdgeVoiceName(voice);
  const xmlLang = resolveTtsLang(voice);
  const safeRate = /^[+-]\d+%$/.test(String(rate || '').trim()) ? String(rate).trim() : '+0%';
  const safeText = sanitizeEdgeTtsText(text);
  if (!safeText) throw new Error('Empty speakable text after sanitization');

  const connId = randomHex32();
  const reqId = randomHex32();
  const muid = randomHex32().toUpperCase();
  const gec = generateEdgeSecMsGecV2();
  const wsUrl =
    `https://speech.platform.bing.com/consumer/speech/synthesize/readaloud/edge/v1` +
    `?TrustedClientToken=${EDGE_TTS_TRUSTED_CLIENT_TOKEN}` +
    `&ConnectionId=${connId}` +
    `&Sec-MS-GEC=${gec}` +
    `&Sec-MS-GEC-Version=${EDGE_TTS_SEC_MS_GEC_VERSION}`;

  const resp = await fetch(wsUrl, {
    headers: {
      Upgrade: 'websocket',
      Pragma: 'no-cache',
      'Cache-Control': 'no-cache',
      Origin: 'chrome-extension://jdiccldimpdaibmpdkjnbmckianbfold',
      'User-Agent':
        `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ` +
        `(KHTML, like Gecko) Chrome/${EDGE_TTS_CHROMIUM_MAJOR}.0.0.0 Safari/537.36 ` +
        `Edg/${EDGE_TTS_CHROMIUM_MAJOR}.0.0.0`,
      'Accept-Language': 'en-US,en;q=0.9',
      Cookie: `muid=${muid};`,
    },
  });

  if (resp.status === 403) {
    const serverDateStr = resp.headers.get('date');
    if (serverDateStr) {
      const serverTs = Date.parse(serverDateStr);
      if (Number.isFinite(serverTs)) {
        edgeTtsClockSkewSeconds = serverTs / 1000 - Date.now() / 1000;
      }
    }
    throw new Error(`Edge TTS HTTP 403 Forbidden`);
  }

  const ws = resp.webSocket;
  if (!ws) {
    throw new Error(`Edge TTS WebSocket upgrade failed (HTTP ${resp.status})`);
  }

  ws.accept();

  return await new Promise((resolve, reject) => {
    const chunks = [];
    let settled = false;
    let turnEnded = false;

    const finish = (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        ws.close(1000, 'done');
      } catch {
        // ignore close error
      }
      if (err) {
        reject(err);
        return;
      }
      const totalBytes = chunks.reduce((sum, c) => sum + c.byteLength, 0);
      if (totalBytes <= 0) {
        reject(new Error('Edge TTS returned 0 audio bytes'));
        return;
      }
      const out = new Uint8Array(totalBytes);
      let offset = 0;
      for (const c of chunks) {
        out.set(c, offset);
        offset += c.byteLength;
      }
      resolve(out);
    };

    const timer = setTimeout(() => {
      finish(new Error(`Edge TTS timeout after ${timeoutMs}ms`));
    }, timeoutMs);

    ws.addEventListener('message', (event) => {
      if (settled) return;
      if (typeof event.data === 'string') {
        if (event.data.includes('Path:turn.end')) {
          turnEnded = true;
          finish(null);
        }
        return;
      }
      if (event.data instanceof ArrayBuffer) {
        const bytes = new Uint8Array(event.data);
        if (bytes.byteLength < 2) return;
        const headerLen = (bytes[0] << 8) | bytes[1];
        if (2 + headerLen > bytes.byteLength) return;
        const headerText = new TextDecoder().decode(bytes.subarray(2, 2 + headerLen));
        if (headerText.includes('Path:audio') && bytes.byteLength > 2 + headerLen) {
          chunks.push(bytes.subarray(2 + headerLen));
        }
      }
    });

    ws.addEventListener('error', () => {
      finish(new Error('Edge TTS WebSocket error'));
    });

    ws.addEventListener('close', (ev) => {
      if (settled) return;
      if (turnEnded && chunks.length > 0) {
        finish(null);
      } else {
        finish(new Error(`Edge TTS WebSocket closed (${ev.code || 1006}) before turn.end`));
      }
    });

    try {
      const ts = formatEdgeTimestamp();
      ws.send(
        `X-Timestamp:${ts}\r\n` +
          'Content-Type:application/json; charset=utf-8\r\n' +
          'Path:speech.config\r\n\r\n' +
          '{"context":{"synthesis":{"audio":{"metadataoptions":{"sentenceBoundaryEnabled":"false","wordBoundaryEnabled":"false"},"outputFormat":"audio-24khz-48kbitrate-mono-mp3"}}}}\r\n',
      );
      const ssml =
        `<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='${xmlLang}'>` +
        `<voice name='${ssmlVoice}'>` +
        `<prosody pitch='+0Hz' rate='${safeRate}' volume='+0%'>${safeText}</prosody>` +
        `</voice></speak>`;
      ws.send(
        `X-RequestId:${reqId}\r\n` +
          'Content-Type:application/ssml+xml\r\n' +
          `X-Timestamp:${ts}\r\n` +
          'Path:ssml\r\n\r\n' +
          ssml,
      );
    } catch (err) {
      finish(err instanceof Error ? err : new Error(String(err)));
    }
  });
}

async function callAzureSpeechSsml({ ssml, env, timeoutMs = 20000 }) {
  const azureKey = String(env.AZURE_SPEECH_KEY || '').trim();
  const azureRegion =
    String(env.AZURE_SPEECH_REGION || DEFAULT_AZURE_SPEECH_REGION).trim() ||
    DEFAULT_AZURE_SPEECH_REGION;
  if (!azureKey) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(
      `https://${encodeURIComponent(azureRegion)}.tts.speech.microsoft.com/cognitiveservices/v1`,
      {
        method: 'POST',
        headers: {
          'Ocp-Apim-Subscription-Key': azureKey,
          'Content-Type': 'application/ssml+xml',
          'X-Microsoft-OutputFormat': 'audio-24khz-48kbitrate-mono-mp3',
          'User-Agent': 'hnue-quiz-tts',
        },
        body: ssml,
        signal: controller.signal,
      },
    );
    if (!res.ok) {
      let detail = '';
      try {
        detail = (await res.text()).replace(/\s+/g, ' ').trim().slice(0, 140);
      } catch {
        // ignore error body
      }
      throw new Error(`Azure TTS HTTP ${res.status}${detail ? `: ${detail}` : ''}`);
    }
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.byteLength <= 256) {
      throw new Error(`Azure TTS returned insufficient bytes (${bytes.byteLength})`);
    }
    return bytes;
  } finally {
    clearTimeout(timer);
  }
}

async function synthesizeAzureSpeechRest({
  text,
  voice,
  rate,
  accent,
  breakMs = LISTENING_BREAK_DEFAULT_MS,
  turns = null,
  env,
  timeoutMs = 20000,
}) {
  const azureKey = String(env.AZURE_SPEECH_KEY || '').trim();
  if (!azureKey) return null;

  const accentProfile = resolveAccentProfile(accent, voice, resolveTtsLang(voice));
  const resolvedTurns =
    Array.isArray(turns) && turns.length > 0
      ? turns
      : parseDialogueTurns(text, { accentProfile, primaryVoice: voice }).turns;

  const xmlLang = accentProfile.lang || resolveTtsLang(voice);
  const batches = buildAzureSsmlBatches({
    turns: resolvedTurns,
    xmlLang,
    rate,
    breakMs,
  });
  if (batches.length === 0) {
    throw new Error('Empty speakable text after sanitization');
  }

  const audioParts = [];
  for (const ssml of batches) {
    const part = await callAzureSpeechSsml({ ssml, env, timeoutMs });
    if (part && part.byteLength > 256) {
      audioParts.push(part);
    }
  }
  const combined = concatMp3Buffers(audioParts);
  if (combined.byteLength <= 256) {
    throw new Error(`Azure TTS returned insufficient bytes (${combined.byteLength})`);
  }
  return combined;
}

function splitGoogleTtsChunks(rawText, maxLen = 180) {
  const clean = String(rawText || '').replace(/\s+/g, ' ').trim();
  if (!clean) return [];

  const sentenceParts = clean
    .split(/(?<=[.?!;:\n…])\s+/)
    .map((p) => p.trim())
    .filter(Boolean);

  const chunks = [];
  let current = '';

  const flush = () => {
    if (current.trim()) {
      chunks.push(current.trim());
      current = '';
    }
  };

  const pushLongPart = (part) => {
    const subParts = part
      .split(/(?<=,)\s+/)
      .map((s) => s.trim())
      .filter(Boolean);
    for (const sub of subParts) {
      if (sub.length <= maxLen) {
        if (!current) {
          current = sub;
        } else if (current.length + 1 + sub.length <= maxLen) {
          current += ` ${sub}`;
        } else {
          flush();
          current = sub;
        }
        continue;
      }
      const words = sub.split(/\s+/).filter(Boolean);
      for (const word of words) {
        if (word.length > maxLen) {
          flush();
          for (let i = 0; i < word.length; i += maxLen) {
            chunks.push(word.slice(i, i + maxLen));
          }
          continue;
        }
        if (!current) {
          current = word;
        } else if (current.length + 1 + word.length <= maxLen) {
          current += ` ${word}`;
        } else {
          flush();
          current = word;
        }
      }
    }
  };

  for (const part of sentenceParts) {
    if (part.length <= maxLen) {
      if (!current) {
        current = part;
      } else if (current.length + 1 + part.length <= maxLen) {
        current += ` ${part}`;
      } else {
        flush();
        current = part;
      }
    } else {
      flush();
      pushLongPart(part);
    }
  }
  flush();
  return chunks;
}

async function fetchGoogleTtsChunk(chunkText, tl, timeoutMs = 8000) {
  const endpoint = `https://translate.google.com/translate_tts?ie=UTF-8&tl=${encodeURIComponent(tl)}&client=tw-ob&q=${encodeURIComponent(chunkText)}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(endpoint, {
      method: 'GET',
      headers: {
        'User-Agent':
          `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ` +
          `(KHTML, like Gecko) Chrome/${EDGE_TTS_CHROMIUM_MAJOR}.0.0.0 Safari/537.36`,
        Referer: 'https://translate.google.com/',
      },
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`Google TTS HTTP ${res.status}`);
    }
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.byteLength <= 64) {
      throw new Error(`Google TTS empty chunk (${bytes.byteLength} bytes)`);
    }
    return bytes;
  } finally {
    clearTimeout(timer);
  }
}

async function synthesizeGoogleTtsFallback({ text, voice, timeoutMs = 8000 }) {
  const lang = resolveTtsLang(voice);
  const tl = lang.startsWith('en') ? 'en' : 'vi';
  const chunks = splitGoogleTtsChunks(text, 180);
  if (chunks.length === 0) {
    throw new Error('Empty text for Google TTS');
  }

  const audioParts = new Array(chunks.length);
  for (let i = 0; i < chunks.length; i += 3) {
    const batch = chunks.slice(i, i + 3);
    const results = await Promise.all(
      batch.map((c) => fetchGoogleTtsChunk(c, tl, timeoutMs)),
    );
    for (let j = 0; j < results.length; j += 1) {
      audioParts[i + j] = results[j];
    }
  }

  const totalBytes = audioParts.reduce((sum, p) => sum + (p?.byteLength || 0), 0);
  if (totalBytes <= 256) {
    throw new Error(`Google TTS returned insufficient bytes (${totalBytes})`);
  }
  const combined = new Uint8Array(totalBytes);
  let offset = 0;
  for (const part of audioParts) {
    combined.set(part, offset);
    offset += part.byteLength;
  }
  return combined;
}

async function synthesizeEdgeTtsTurnsFallback({ turns, voice, rate }) {
  const list = Array.isArray(turns) && turns.length > 0 ? turns : [];
  if (list.length === 0) throw new Error('Empty turns for Edge TTS');

  const mergedSameVoice = [];
  for (const t of list) {
    const tVoice = normalizeShortVoiceName(t.voice || voice);
    const tText = String(t.text || '').trim();
    if (!tText) continue;
    const prev = mergedSameVoice[mergedSameVoice.length - 1];
    if (prev && prev.voice === tVoice && prev.text.length + tText.length + 2 <= 1800) {
      prev.text = `${prev.text}. ${tText}`;
    } else {
      mergedSameVoice.push({ voice: tVoice, text: tText });
    }
  }

  const audioParts = new Array(mergedSameVoice.length);
  for (let i = 0; i < mergedSameVoice.length; i += 3) {
    const batch = mergedSameVoice.slice(i, i + 3);
    const results = await Promise.all(
      batch.map((item) =>
        synthesizeEdgeTtsViaWebSocket({
          text: item.text,
          voice: item.voice,
          rate,
        }),
      ),
    );
    for (let j = 0; j < results.length; j += 1) {
      audioParts[i + j] = results[j];
    }
  }
  const combined = concatUint8Arrays(audioParts);
  if (combined.byteLength <= 256) {
    throw new Error(`Edge TTS returned insufficient bytes (${combined.byteLength})`);
  }
  return combined;
}

const QUESTION_HEADER_TURN_RE = /^Question\s+\d+\b/i;

function parseCambridgeExamAudioPlan({
  turns,
  accentProfile,
}) {
  if (!Array.isArray(turns) || turns.length === 0) return null;

  // Detect already-duplicated user script (don't quadruple-repeat!)
  const fullJoined = turns.map((t) => t.text).join('\n');
  if (/\bnow listen again\b/i.test(fullJoined)) {
    return null;
  }

  const narratorVoice = accentProfile.narrator || accentProfile.male;
  const questionIndices = [];
  turns.forEach((t, idx) => {
    const isNarrator = NARRATOR_SPEAKER_RE.test(t.speaker || '');
    if (isNarrator && QUESTION_HEADER_TURN_RE.test(t.text.trim())) {
      questionIndices.push(idx);
    }
  });

  // Case A: Multi-question Part (Part 1 or Part 2) with Question 1..N blocks
  if (questionIndices.length >= 1) {
    const firstQIdx = questionIndices[0];
    const introTurns = turns.slice(0, firstQIdx);
    const items = [];
    for (let i = 0; i < questionIndices.length; i += 1) {
      const start = questionIndices[i];
      const end = i + 1 < questionIndices.length ? questionIndices[i + 1] : turns.length;
      const chunk = turns.slice(start, end);
      const bodyStart = chunk.findIndex(
        (t, cIdx) => cIdx > 0 && !NARRATOR_SPEAKER_RE.test(t.speaker || ''),
      );
      if (bodyStart > 0) {
        items.push({
          leadInTurns: chunk.slice(0, bodyStart),
          bodyTurns: chunk.slice(bodyStart),
        });
      } else {
        items.push({
          leadInTurns: [],
          bodyTurns: chunk,
        });
      }
    }
    return {
      narratorVoice,
      introTurns,
      items,
    };
  }

  // Case B: Long single recording (Part 3 or Part 4) starting with Narrator intro
  const firstSpeakerTurnIdx = turns.findIndex(
    (t) => t.speaker && !NARRATOR_SPEAKER_RE.test(t.speaker),
  );
  const firstIsNarrator = NARRATOR_SPEAKER_RE.test(turns[0]?.speaker || '');
  if (firstIsNarrator && firstSpeakerTurnIdx > 0) {
    return {
      narratorVoice,
      introTurns: turns.slice(0, firstSpeakerTurnIdx),
      items: [
        {
          leadInTurns: [],
          bodyTurns: turns.slice(firstSpeakerTurnIdx),
        },
      ],
    };
  }

  return null;
}

async function getOrCreateCachedCueClip({ env, cacheId, ssml, plainText, voice, rate }) {
  const r2Key = `tts/v1/cue-${cacheId}.mp3`;
  if (env.R2_CDN) {
    try {
      const r2Obj = await env.R2_CDN.get(r2Key);
      if (r2Obj && Number(r2Obj.size ?? 0) > 128) {
        const bytes = new Uint8Array(await r2Obj.arrayBuffer());
        if (bytes.byteLength > 128) return bytes;
      }
    } catch {
      // ignore read failure and synthesize
    }
  }

  let bytes = null;
  if (String(env.AZURE_SPEECH_KEY || '').trim()) {
    bytes = await callAzureSpeechSsml({ ssml, env, timeoutMs: 15000 }).catch(() => null);
  }
  if (!bytes || bytes.byteLength <= 128) {
    const res = await synthesizeEdgeTtsWithFallback({
      text: plainText,
      voice,
      rate,
      turns: [{ speaker: 'Narrator', voice, text: plainText }],
      env,
    });
    bytes = res.audioBytes;
  }

  if (bytes && bytes.byteLength > 128 && env.R2_CDN) {
    await env.R2_CDN.put(r2Key, bytes, {
      httpMetadata: {
        contentType: 'audio/mpeg',
        cacheControl: 'public, max-age=31536000, immutable',
      },
    }).catch(() => {});
  }
  return bytes;
}

async function synthesizeCambridgeRepeatedListening({
  plan,
  accentProfile,
  safeRate,
  breakMs,
  env,
}) {
  const narratorVoice = plan.narratorVoice;
  const narratorLang = resolveTtsLang(narratorVoice) || accentProfile.lang || 'en-GB';
  const hasAnyRepeatableItem = plan.items.some((item) => item.bodyTurns.length > 0);
  if (!hasAnyRepeatableItem) return null;

  const synthTurns = async (segmentTurns) => {
    if (!segmentTurns || segmentTurns.length === 0) return null;
    const outcome = await synthesizeEdgeTtsWithFallback({
      text: segmentTurns.map((t) => stripPauseMarkers(t.text)).join(' '),
      voice: segmentTurns[0].voice || narratorVoice,
      rate: safeRate,
      accent: accentProfile.id,
      breakMs,
      turns: segmentTurns,
      env,
    });
    return outcome.audioBytes;
  };

  const parts = [];
  let providerUsed = String(env.AZURE_SPEECH_KEY || '').trim() ? 'azure' : 'edge';

  if (plan.introTurns.length > 0) {
    const introBytes = await synthTurns(plan.introTurns);
    if (introBytes) parts.push(introBytes);
  }

  // Reused cues (synthesized once across the entire platform & cached in R2)
  const repeatCueSsml =
    `<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='${narratorLang}'>` +
    `<voice name='${normalizeShortVoiceName(narratorVoice)}'>` +
    `<prosody rate='${safeRate}'><break time='1800ms'/>Now listen again.<break time='1000ms'/></prosody>` +
    `</voice></speak>`;
  const repeatCueBytes = await getOrCreateCachedCueClip({
    env,
    cacheId: `repeat-v2-${accentProfile.id}-${safeRate}`,
    ssml: repeatCueSsml,
    plainText: 'Now listen again.',
    voice: narratorVoice,
    rate: safeRate,
  });

  let gapBetweenBytes = null;
  if (plan.items.length > 1) {
    const gapSsml =
      `<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='${narratorLang}'>` +
      `<voice name='${normalizeShortVoiceName(narratorVoice)}'><break time='2600ms'/></voice></speak>`;
    if (String(env.AZURE_SPEECH_KEY || '').trim()) {
      gapBetweenBytes = await getOrCreateCachedCueClip({
        env,
        cacheId: `gap-2600ms-${accentProfile.id}`,
        ssml: gapSsml,
        plainText: ' ',
        voice: narratorVoice,
        rate: '+0%',
      }).catch(() => null);
    }
  }

  for (let i = 0; i < plan.items.length; i += 1) {
    const item = plan.items[i];
    if (item.leadInTurns.length > 0) {
      const leadBytes = await synthTurns(item.leadInTurns);
      if (leadBytes) parts.push(leadBytes);
    }
    if (item.bodyTurns.length > 0) {
      const pass1Res = await synthesizeEdgeTtsWithFallback({
        text: item.bodyTurns.map((t) => stripPauseMarkers(t.text)).join(' '),
        voice: item.bodyTurns[0].voice || narratorVoice,
        rate: safeRate,
        accent: accentProfile.id,
        breakMs,
        turns: item.bodyTurns,
        env,
      });
      providerUsed = pass1Res.provider || providerUsed;
      parts.push(pass1Res.audioBytes);
      if (repeatCueBytes) parts.push(repeatCueBytes);
      // Reuse the exact Pass 1 MP3 buffer for Pass 2 -> saves 50% Azure F0 quota!
      parts.push(pass1Res.audioBytes);
    }
    if (i < plan.items.length - 1 && gapBetweenBytes) {
      parts.push(gapBetweenBytes);
    }
  }

  const audioBytes = concatMp3Buffers(parts);
  if (!audioBytes || audioBytes.byteLength <= 256) {
    throw new Error('Cambridge Listening concatenated buffer empty');
  }
  return { audioBytes, provider: providerUsed };
}

async function synthesizeEdgeTtsWithFallback({
  text,
  voice,
  rate,
  accent,
  breakMs = LISTENING_BREAK_DEFAULT_MS,
  turns = null,
  env,
}) {
  const errors = [];
  const safeRate = normalizeTtsRate(rate);
  const accentProfile = resolveAccentProfile(accent, voice, resolveTtsLang(voice));
  const parsed =
    Array.isArray(turns) && turns.length > 0
      ? { turns, isDialogue: turns.length > 1 }
      : parseDialogueTurns(text, { accentProfile, primaryVoice: voice });
  const activeTurns = parsed.turns;
  const plainSpokenText =
    activeTurns.length > 0
      ? activeTurns.map((t) => stripPauseMarkers(t.text)).filter(Boolean).join('. ')
      : stripPauseMarkers(text);

  // Source 1: Official Azure Speech REST API (priority #1; region defaults to japaneast)
  if (String(env.AZURE_SPEECH_KEY || '').trim()) {
    try {
      const azureBytes = await synthesizeAzureSpeechRest({
        text,
        voice,
        rate: safeRate,
        accent: accentProfile.id,
        breakMs,
        turns: activeTurns,
        env,
      });
      if (azureBytes && azureBytes.byteLength > 256) {
        return { audioBytes: azureBytes, provider: 'azure' };
      }
    } catch (err) {
      errors.push(`azure: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  const edgeTurnsSanitized = activeTurns.map((t) => ({
    ...t,
    text: stripPauseMarkers(t.text),
  })).filter((t) => t.text);

  // Source 2: Microsoft Edge TTS WebSocket fallback
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    try {
      const edgeBytes =
        edgeTurnsSanitized.length > 1
          ? await synthesizeEdgeTtsTurnsFallback({
              turns: edgeTurnsSanitized,
              voice,
              rate: safeRate,
            })
          : await synthesizeEdgeTtsViaWebSocket({
              text: plainSpokenText,
              voice: edgeTurnsSanitized[0]?.voice || voice,
              rate: safeRate,
            });
      if (edgeBytes && edgeBytes.byteLength > 256) {
        return { audioBytes: edgeBytes, provider: 'edge' };
      }
    } catch (err) {
      errors.push(`edge#${attempt}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // Source 3: Google Translate TTS chunked MP3 fallback
  try {
    const googleBytes = await synthesizeGoogleTtsFallback({
      text: plainSpokenText,
      voice: activeTurns[0]?.voice || voice,
    });
    if (googleBytes && googleBytes.byteLength > 256) {
      return { audioBytes: googleBytes, provider: 'google' };
    }
  } catch (err) {
    errors.push(`google: ${err instanceof Error ? err.message : String(err)}`);
  }

  // Source 4: Optional custom TTS upstream URL
  const customUpstream = String(env.EDGE_TTS_UPSTREAM_URL || '').trim().replace(/\/+$/, '');
  if (customUpstream) {
    try {
      const res = await fetch(customUpstream, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: 'tts-1',
          input: plainSpokenText,
          text: plainSpokenText,
          voice,
          rate: safeRate,
        }),
      });
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      if (res.ok && ct.startsWith('audio/')) {
        const buf = new Uint8Array(await res.arrayBuffer());
        if (buf.byteLength > 256) {
          return { audioBytes: buf, provider: 'custom' };
        }
      }
      errors.push(`custom: HTTP ${res.status}`);
    } catch (err) {
      errors.push(`custom: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  throw new Error(`All TTS providers failed (${errors.join('; ') || 'unknown'})`);
}

export async function handleTtsRequest(request, env, ctx) {
  if (!['GET', 'HEAD', 'POST'].includes(request.method)) {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  const url = new URL(request.url);
  let text = '';
  let voice = 'vi-VN-HoaiMyNeural';
  let rate = '+0%';
  let accent = '';
  let breakMs = LISTENING_BREAK_DEFAULT_MS;

  if (request.method === 'POST') {
    const body = await readJsonBodySafe(request);
    if (body && typeof body === 'object') {
      text = typeof body.text === 'string' ? body.text : typeof body.input === 'string' ? body.input : '';
      if (typeof body.voice === 'string' && body.voice.trim()) voice = body.voice.trim();
      if (typeof body.rate === 'string' && body.rate.trim()) {
        rate = body.rate.trim();
      } else if (typeof body.rate === 'number' || typeof body.speed === 'number' || typeof body.speed === 'string') {
        rate = body.rate ?? body.speed;
      }
      if (typeof body.accent === 'string' && body.accent.trim()) accent = body.accent.trim();
      if (Number.isFinite(Number(body.breakMs))) {
        breakMs = Math.min(2000, Math.max(150, Math.round(Number(body.breakMs))));
      }
    }
  }

  if (!text) {
    text = url.searchParams.get('text') || '';
    const qVoice = url.searchParams.get('voice');
    const qRate = url.searchParams.get('rate') || url.searchParams.get('speed');
    const qAccent = url.searchParams.get('accent');
    const qBreak = url.searchParams.get('breakMs');
    if (qVoice && qVoice.trim()) voice = qVoice.trim();
    if (qRate && qRate.trim()) rate = qRate.trim();
    if (qAccent && qAccent.trim()) accent = qAccent.trim();
    if (qBreak && Number.isFinite(Number(qBreak))) {
      breakMs = Math.min(2000, Math.max(150, Math.round(Number(qBreak))));
    }
  }

  text = text.trim();
  if (!text) return jsonResponse({ error: 'Missing text' }, 400);
  if (text.length > EDGE_TTS_MAX_TEXT_LEN) {
    return jsonResponse(
      { error: `Text too long (${text.length} chars, max ${EDGE_TTS_MAX_TEXT_LEN})` },
      400,
    );
  }

  const safeRate = normalizeTtsRate(rate);
  const hashInput =
    accent || breakMs !== LISTENING_BREAK_DEFAULT_MS
      ? `${voice}|${accent}|${breakMs}|${safeRate}|${text}`
      : `${voice}|${safeRate}|${text}`;
  const digestBuf = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(hashInput),
  );
  const hashHex = Array.from(new Uint8Array(digestBuf), (b) => b.toString(16).padStart(2, '0')).join('');
  const r2Key = `tts/v1/${hashHex}.mp3`;
  const cacheKey = new Request(`https://edge-tts-cache.local/v1/${hashHex}`, { method: 'GET' });
  const cache = caches.default;

  // Layer 1: Edge Cache
  const cached = await cache.match(cacheKey);
  if (cached) {
    const ct = (cached.headers.get('content-type') || '').toLowerCase();
    if (ct.startsWith('audio/')) {
      const edgeRes = withCors(cached, {
        'Content-Type': 'audio/mpeg',
        'Cache-Control': 'public, max-age=2592000, immutable',
        'X-Cache': 'EDGE-HIT',
        'X-TTS-Provider': 'edge-cache',
      });
      return request.method === 'HEAD'
        ? new Response(null, { status: 200, headers: edgeRes.headers })
        : edgeRes;
    }
  }

  // Layer 2: Persistent R2 Cache
  if (env.R2_CDN) {
    try {
      const r2Obj = await env.R2_CDN.get(r2Key);
      if (r2Obj && Number(r2Obj.size ?? 0) > 256) {
        const audioBytes = new Uint8Array(await r2Obj.arrayBuffer());
        if (audioBytes.byteLength > 256) {
          const r2Res = new Response(audioBytes, {
            status: 200,
            headers: {
              ...CORS_HEADERS,
              'Content-Type': 'audio/mpeg',
              'Content-Length': String(audioBytes.byteLength),
              'Cache-Control': 'public, max-age=2592000, immutable',
              'X-Cache': 'R2-HIT',
              'X-TTS-Provider': 'r2',
            },
          });
          if (ctx && typeof ctx.waitUntil === 'function') {
            ctx.waitUntil(cache.put(cacheKey, r2Res.clone()).catch(() => {}));
          }
          return request.method === 'HEAD'
            ? new Response(null, { status: 200, headers: r2Res.headers })
            : r2Res;
        }
      }
    } catch {
      // fallback to multi-provider TTS synthesis
    }
  }

  // Layer 3: Synthesize & persist in background (only if > 256 bytes)
  try {
    const { audioBytes, provider } = await synthesizeEdgeTtsWithFallback({
      text,
      voice,
      rate: safeRate,
      accent,
      breakMs,
      env,
    });
    if (!audioBytes || audioBytes.byteLength <= 256) {
      return jsonResponse({ error: 'TTS audio payload too small' }, 502);
    }
    const audioRes = new Response(audioBytes, {
      status: 200,
      headers: {
        ...CORS_HEADERS,
        'Content-Type': 'audio/mpeg',
        'Content-Length': String(audioBytes.byteLength),
        'Cache-Control': 'public, max-age=2592000, immutable',
        'X-Cache': 'MISS',
        'X-TTS-Provider': provider,
      },
    });
    if (ctx && typeof ctx.waitUntil === 'function') {
      if (env.R2_CDN) {
        ctx.waitUntil(
          env.R2_CDN.put(r2Key, audioBytes, {
            httpMetadata: {
              contentType: 'audio/mpeg',
              cacheControl: 'public, max-age=2592000, immutable',
            },
          }).catch(() => {}),
        );
      }
      ctx.waitUntil(cache.put(cacheKey, audioRes.clone()).catch(() => {}));
    }
    return request.method === 'HEAD'
      ? new Response(null, { status: 200, headers: audioRes.headers })
      : audioRes;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return jsonResponse({ error: msg }, 502);
  }
}

/**
 * POST /api/cf/tts/listening
 * Authenticated endpoint for generating & R2-deduplicating English Listening audio (.mp3)
 * with multi-speaker SSML (Man:/Woman:/Speaker A:/Speaker B:) and 500ms turn breaks.
 */
export async function handleListeningTtsRequest(request, env, userId) {
  if (request.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }
  if (!env.R2_CDN) {
    return jsonResponse({ error: 'R2_CDN binding missing' }, 500);
  }

  const rlOverall = await checkKvRateLimit(env, {
    scope: 'tts_listening_req',
    key: userId,
    limit: 60,
    windowSeconds: 600,
    message: 'Bạn gửi quá nhiều yêu cầu tạo Audio Listening. Vui lòng thử lại sau ít phút.',
  });
  if (!rlOverall.allowed) {
    return rateLimitResponse(rlOverall);
  }

  const body = await readJsonBodySafe(request);
  if (!body || typeof body !== 'object') {
    return jsonResponse({ error: 'Invalid JSON body' }, 400);
  }

  const rawScript =
    typeof body.script === 'string'
      ? body.script
      : typeof body.text === 'string'
        ? body.text
        : typeof body.input === 'string'
          ? body.input
          : '';
  const normalizedScript = rawScript
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.trimEnd())
    .join('\n')
    .trim();

  if (!normalizedScript) {
    return jsonResponse({ error: 'Thiếu nội dung kịch bản Listening (script)' }, 400);
  }
  if (normalizedScript.length > LISTENING_TTS_MAX_SCRIPT_LEN) {
    return jsonResponse(
      {
        error: `Kịch bản quá dài (${normalizedScript.length} ký tự, tối đa ${LISTENING_TTS_MAX_SCRIPT_LEN} ký tự).`,
      },
      400,
    );
  }

  const rawAccent = typeof body.accent === 'string' ? body.accent.trim() : '';
  const rawVoice = typeof body.voice === 'string' ? body.voice.trim() : '';
  const rawMaleVoice = typeof body.maleVoice === 'string' ? body.maleVoice.trim() : '';
  const rawFemaleVoice = typeof body.femaleVoice === 'string' ? body.femaleVoice.trim() : '';
  const looksCambridgeScript =
    /\b(?:Part\s+(?:One|Two|Three|Four)|Now\s+look\s+at\s+Part)\b/i.test(normalizedScript) ||
    PAUSE_MARKER_RE.test(normalizedScript);
  PAUSE_MARKER_RE.lastIndex = 0;
  const defaultAccent = looksCambridgeScript ? 'en-GB' : 'en-US';
  const accentProfile = resolveAccentProfile(rawAccent, rawVoice, defaultAccent);

  const maleVoice = resolveShortVoiceForOption(rawMaleVoice || accentProfile.male, accentProfile);
  const femaleVoice = resolveShortVoiceForOption(rawFemaleVoice || accentProfile.female, accentProfile);
  const primaryVoice = resolveShortVoiceForOption(
    rawVoice || accentProfile.narrator || femaleVoice,
    accentProfile,
  );
  const safeRate = normalizeTtsRate(body.rate ?? body.speed ?? '+0%');
  const breakMs = Number.isFinite(Number(body.breakMs))
    ? Math.min(2000, Math.max(150, Math.round(Number(body.breakMs))))
    : LISTENING_BREAK_DEFAULT_MS;
  const allowAutoRepeat = body.repeatTwice !== false;

  const parsed = parseDialogueTurns(normalizedScript, {
    accentProfile,
    primaryVoice,
    maleVoice,
    femaleVoice,
    splitParagraphs: true,
  });

  if (!parsed.turns || parsed.turns.length === 0) {
    return jsonResponse({ error: 'Không có nội dung đọc hợp lệ trong script.' }, 400);
  }

  const cambridgePlan = allowAutoRepeat
    ? parseCambridgeExamAudioPlan({ turns: parsed.turns, accentProfile })
    : null;

  const hashPayload = [
    'listening:v4',
    cambridgePlan ? 'cambridge-repeat' : 'single-pass',
    accentProfile.id,
    primaryVoice,
    maleVoice,
    femaleVoice,
    safeRate,
    String(breakMs),
    normalizedScript,
  ].join('|');
  const digestBuf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(hashPayload));
  const hashHex = Array.from(new Uint8Array(digestBuf), (b) => b.toString(16).padStart(2, '0')).join('');
  const r2Key = `audio/listening/${hashHex}.mp3`;
  const publicUrl = `${LISTENING_R2_PUBLIC_ORIGIN}/${r2Key}`;

  // Deduplicate against R2 before invoking Azure Speech / rate-limiting synthesis
  try {
    const existing = await env.R2_CDN.head(r2Key);
    if (existing && Number(existing.size ?? 0) > 256) {
      return jsonResponse(
        {
          ok: true,
          cached: true,
          key: r2Key,
          publicUrl,
          provider: existing.customMetadata?.provider || 'r2',
          byteLength: Number(existing.size),
          accent: accentProfile.id,
          voice: primaryVoice,
          rate: safeRate,
          breakMs,
          multiSpeaker: parsed.isDialogue,
          turnCount: parsed.turns.length,
          speakers: parsed.speakers,
        },
        200,
        { 'X-Cache': 'R2-HIT', 'X-TTS-Provider': 'r2' },
      );
    }
  } catch {
    // proceed to synthesis if R2 head fails
  }

  const rlSynth = await checkKvRateLimit(env, {
    scope: 'tts_listening_synth',
    key: userId,
    limit: 20,
    windowSeconds: 600,
    message: 'Bạn đã tạo quá 20 file Audio Listening mới trong 10 phút. Vui lòng đợi ít phút.',
  });
  if (!rlSynth.allowed) {
    return rateLimitResponse(rlSynth);
  }

  try {
    const { audioBytes, provider } = cambridgePlan
      ? await synthesizeCambridgeRepeatedListening({
          plan: cambridgePlan,
          accentProfile,
          safeRate,
          breakMs,
          env,
        })
      : await synthesizeEdgeTtsWithFallback({
          text: normalizedScript,
          voice: primaryVoice,
          rate: safeRate,
          accent: accentProfile.id,
          breakMs,
          turns: parsed.turns,
          env,
        });
    if (!audioBytes || audioBytes.byteLength <= 256) {
      return jsonResponse({ error: 'Audio Listening tạo ra không hợp lệ (quá nhỏ).' }, 502);
    }

    const rawScriptSnippet = normalizedScript
      .split('\n')
      .map((l) => l.trim())
      .find((l) => l.length > 0) || 'Listening Audio';
    const customTitle =
      typeof body.title === 'string' && body.title.trim()
        ? body.title.trim()
        : rawScriptSnippet.replace(/^(?:Narrator|Man|Woman|Speaker\s*[A-Z0-9])\s*[:：]\s*/i, '').trim();
    const cleanTitle = customTitle.replace(/[\r\n\t]+/g, ' ').slice(0, 140);

    await env.R2_CDN.put(r2Key, audioBytes, {
      httpMetadata: {
        contentType: 'audio/mpeg',
        cacheControl: 'public, max-age=31536000, immutable',
      },
      customMetadata: {
        provider,
        accent: accentProfile.id,
        rate: safeRate,
        createdBy: userId,
        ownerId: userId,
        ...(cleanTitle ? { title: cleanTitle, originalName: `${cleanTitle}.mp3` } : {}),
      },
    });

    return jsonResponse(
      {
        ok: true,
        cached: false,
        key: r2Key,
        publicUrl,
        provider,
        byteLength: audioBytes.byteLength,
        accent: accentProfile.id,
        voice: primaryVoice,
        rate: safeRate,
        breakMs,
        multiSpeaker: parsed.isDialogue,
        turnCount: parsed.turns.length,
        speakers: parsed.speakers,
      },
      200,
      { 'X-Cache': 'MISS', 'X-TTS-Provider': provider },
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return jsonResponse({ error: `Không thể tạo Audio Listening: ${msg}` }, 502);
  }
}
