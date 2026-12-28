import { CORS_HEADERS } from '../lib/constants.js';
import {
  jsonResponse,
  randomHex32,
  readJsonBodySafe,
  withCors,
} from '../lib/http.js';

// ============================================================
// Edge Neural TTS (Direct Microsoft Edge Read Aloud WebSocket)
// ============================================================
const EDGE_TTS_TRUSTED_CLIENT_TOKEN = '6A5AA1D4EAFF4E9FB37E23D68491D6F4';

const EDGE_TTS_CHROMIUM_FULL_VERSION = '155.0.4283.45';

const EDGE_TTS_CHROMIUM_MAJOR = '155';

const EDGE_TTS_SEC_MS_GEC_VERSION = `2-${EDGE_TTS_CHROMIUM_FULL_VERSION}`;

const EDGE_TTS_WIN_EPOCH = 11644473600;

const EDGE_TTS_MAX_TEXT_LEN = 2500;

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

function sanitizeEdgeTtsText(rawText) {
  return String(rawText || '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ')
    .replace(/&/g, ' và ')
    .replace(/[<>]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function resolveTtsLang(rawVoice) {
  const v = String(rawVoice || '').trim().toLowerCase();
  if (v.startsWith('en-')) return 'en-US';
  if (v.startsWith('vi-')) return 'vi-VN';
  const match = String(rawVoice || '').match(/\(([a-z]{2}-[A-Z]{2}),/);
  if (match?.[1]) return match[1];
  return 'vi-VN';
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

async function synthesizeAzureSpeechRest({ text, voice, rate, env, timeoutMs = 12000 }) {
  const azureKey = String(env.AZURE_SPEECH_KEY || '').trim();
  const azureRegion = String(env.AZURE_SPEECH_REGION || '').trim();
  if (!azureKey || !azureRegion) return null;

  const shortVoice = normalizeShortVoiceName(voice);
  const xmlLang = resolveTtsLang(shortVoice);
  const safeRate = /^[+-]\d+%$/.test(String(rate || '').trim()) ? String(rate).trim() : '+0%';
  const safeText = sanitizeEdgeTtsText(text);
  if (!safeText) throw new Error('Empty speakable text after sanitization');

  const ssml =
    `<speak version='1.0' xml:lang='${xmlLang}'>` +
    `<voice name='${shortVoice}'>` +
    `<prosody rate='${safeRate}'>${safeText}</prosody>` +
    `</voice></speak>`;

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
      throw new Error(`Azure TTS HTTP ${res.status}`);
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

async function synthesizeEdgeTtsWithFallback({ text, voice, rate, env }) {
  const errors = [];

  // Source 1: Official Azure Speech REST API (if configured via secrets)
  if (env.AZURE_SPEECH_KEY && env.AZURE_SPEECH_REGION) {
    try {
      const azureBytes = await synthesizeAzureSpeechRest({ text, voice, rate, env });
      if (azureBytes && azureBytes.byteLength > 256) {
        return { audioBytes: azureBytes, provider: 'azure' };
      }
    } catch (err) {
      errors.push(`azure: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // Source 2: Microsoft Edge TTS WebSocket
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    try {
      const edgeBytes = await synthesizeEdgeTtsViaWebSocket({ text, voice, rate });
      if (edgeBytes && edgeBytes.byteLength > 256) {
        return { audioBytes: edgeBytes, provider: 'edge' };
      }
    } catch (err) {
      errors.push(`edge#${attempt}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // Source 3: Google Translate TTS chunked MP3 fallback
  try {
    const googleBytes = await synthesizeGoogleTtsFallback({ text, voice });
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
        body: JSON.stringify({ model: 'tts-1', input: text, text, voice, rate }),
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

  if (request.method === 'POST') {
    const body = await readJsonBodySafe(request);
    if (body && typeof body === 'object') {
      text = typeof body.text === 'string' ? body.text : typeof body.input === 'string' ? body.input : '';
      if (typeof body.voice === 'string' && body.voice.trim()) voice = body.voice.trim();
      if (typeof body.rate === 'string' && body.rate.trim()) rate = body.rate.trim();
    }
  }

  if (!text) {
    text = url.searchParams.get('text') || '';
    const qVoice = url.searchParams.get('voice');
    const qRate = url.searchParams.get('rate');
    if (qVoice && qVoice.trim()) voice = qVoice.trim();
    if (qRate && qRate.trim()) rate = qRate.trim();
  }

  text = text.trim();
  if (!text) return jsonResponse({ error: 'Missing text' }, 400);
  if (text.length > EDGE_TTS_MAX_TEXT_LEN) {
    return jsonResponse(
      { error: `Text too long (${text.length} chars, max ${EDGE_TTS_MAX_TEXT_LEN})` },
      400,
    );
  }

  const safeRate = /^[+-]\d+%$/.test(rate) ? rate : '+0%';
  const digestBuf = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(`${voice}|${safeRate}|${text}`),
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
