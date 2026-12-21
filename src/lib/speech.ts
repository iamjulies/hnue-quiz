/**
 * Helpers for Web Speech API (window.speechSynthesis) text-to-speech on study notes.
 */

export function isSpeechSynthesisSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof window.SpeechSynthesisUtterance !== 'undefined'
  );
}

/**
 * Converts Markdown + LaTeX/mhchem study notes into natural spoken text.
 */
export function markdownToSpeakableText(
  markdown: string,
  language: 'vi' | 'en' = 'vi',
): string {
  if (!markdown) return '';
  const isEn = language === 'en';
  let text = markdown.replace(/\r\n/g, '\n');

  // 1. Replace diagram/code fenced blocks (both 4-backtick wrappers and 3-backtick blocks)
  text = text.replace(/```(?:mermaid|chart)\b[\s\S]*?```/gi, isEn ? ' See the diagram. ' : ' Xem sơ đồ minh họa. ');
  text = text.replace(/```(?:svg|smiles)\b[\s\S]*?```/gi, isEn ? ' See the illustration. ' : ' Xem hình vẽ minh họa. ');
  text = text.replace(/```[\s\S]*?```/g, ' ');

  // 2. Links and images
  text = text.replace(/!\[([^\]]*)\]\([^)]+\)/g, (_, alt: string) =>
    alt ? ` ${alt} ` : isEn ? ' See the illustration. ' : ' Xem hình vẽ minh họa. ',
  );
  text = text.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');

  // 3. Remove table separator rows and pipe delimiters
  text = text.replace(/^\s*\|?(?:\s*:?-{2,}:?\s*\|)+\s*$/gm, ' ');
  text = text.replace(/\|/g, ', ');

  // 4. Clean LaTeX & Chemistry expressions
  text = text.replace(/\$\$([\s\S]*?)\$\$/g, ' $1 ');
  text = text.replace(/\$([^$\n]+?)\$/g, ' $1 ');
  text = text.replace(/\\ce\{([^}]*)\}/g, '$1');
  text = text.replace(/\\text\{([^}]*)\}/g, '$1');
  text = text.replace(/\\mathrm\{([^}]*)\}/g, '$1');
  text = text.replace(/\\mathbf\{([^}]*)\}/g, '$1');
  text = text.replace(
    /\\frac\{([^{}]+)\}\{([^{}]+)\}/g,
    isEn ? '$1 over $2' : '$1 phần $2',
  );
  text = text.replace(
    /\\sqrt\{([^{}]+)\}/g,
    isEn ? 'square root of $1' : 'căn bậc hai của $1',
  );

  // Common LaTeX arrows & operators
  const replacements: Array<[RegExp, string]> = [
    [/\\rightleftharpoons|\\leftrightarrow/g, isEn ? ' reversible ' : ' thuận nghịch '],
    [/\\rightarrow|\\longrightarrow|\\to\b/g, isEn ? ' yields ' : ' suy ra '],
    [/\\Rightarrow|\\implies/g, isEn ? ' implies ' : ' suy ra '],
    [/\\approx/g, isEn ? ' approximately ' : ' xấp xỉ '],
    [/\\leq|\\le\b/g, isEn ? ' less than or equal to ' : ' nhỏ hơn hoặc bằng '],
    [/\\geq|\\ge\b/g, isEn ? ' greater than or equal to ' : ' lớn hơn hoặc bằng '],
    [/\\neq|\\ne\b/g, isEn ? ' not equal to ' : ' khác '],
    [/\\times|\\cdot/g, isEn ? ' times ' : ' nhân '],
    [/\\pm/g, isEn ? ' plus or minus ' : ' cộng trừ '],
    [/\\infty/g, isEn ? ' infinity ' : ' vô cùng '],
    [/\^\{\\circ\}|\\circ/g, isEn ? ' degrees ' : ' độ '],
    [/\\Delta\b/g, ' delta '],
    [/\\alpha\b/g, ' alpha '],
    [/\\beta\b/g, ' beta '],
    [/\\gamma\b/g, ' gamma '],
    [/\\lambda\b/g, ' lambda '],
    [/\\sigma\b/g, ' sigma '],
    [/\\pi\b/g, ' pi '],
    [/\\mu\b/g, ' muy '],
    [/\\theta\b/g, ' theta '],
  ];
  for (const [pattern, replacement] of replacements) {
    text = text.replace(pattern, replacement);
  }

  // Strip any remaining LaTeX commands & braces so TTS never says "backslash"
  text = text.replace(/\\[a-zA-Z]+/g, ' ');
  text = text.replace(/[\\{}]/g, ' ');

  // 5. Strip Markdown formatting
  text = text.replace(/^\s{0,3}#{1,6}\s+/gm, '');
  text = text.replace(/^\s*>\s?/gm, '');
  text = text.replace(/^\s*[-*+]\s+/gm, '');
  text = text.replace(/^\s*\d+\.\s+/gm, '');
  text = text.replace(/[*_~`]+/g, '');
  text = text.replace(/<[^>]+>/g, ' ');

  // 6. Collapse whitespace while preserving line breaks as sentence pauses
  text = text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .join('. ');

  return text
    .replace(/\s+([.,!?;:])/g, '$1')
    .replace(/\.{2,}/g, '.')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/**
 * Splits clean spoken text into ~180-240 char chunks for reliable cross-browser Web Speech playback.
 */
export function splitSpeechChunks(text: string, maxLen = 220): string[] {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];

  const rawSentences = cleaned.split(/(?<=[.!?;])\s+/);
  const chunks: string[] = [];
  let current = '';

  const pushCurrent = () => {
    const trimmed = current.trim();
    if (trimmed) chunks.push(trimmed);
    current = '';
  };

  for (const sentence of rawSentences) {
    const s = sentence.trim();
    if (!s) continue;

    if (s.length > maxLen) {
      pushCurrent();
      // Split long sentence by comma or word boundary
      const subParts = s.split(/(?<=,)\s+/);
      let sub = '';
      for (const part of subParts) {
        if (part.length > maxLen) {
          if (sub.trim()) {
            chunks.push(sub.trim());
            sub = '';
          }
          const words = part.split(/\s+/);
          let wordBuf = '';
          for (const w of words) {
            if ((wordBuf + ' ' + w).trim().length > maxLen && wordBuf) {
              chunks.push(wordBuf.trim());
              wordBuf = w;
            } else {
              wordBuf = wordBuf ? `${wordBuf} ${w}` : w;
            }
          }
          if (wordBuf.trim()) chunks.push(wordBuf.trim());
        } else if ((sub + ' ' + part).trim().length > maxLen && sub) {
          chunks.push(sub.trim());
          sub = part;
        } else {
          sub = sub ? `${sub} ${part}` : part;
        }
      }
      if (sub.trim()) chunks.push(sub.trim());
      continue;
    }

    if ((current + ' ' + s).trim().length > maxLen && current) {
      pushCurrent();
      current = s;
    } else {
      current = current ? `${current} ${s}` : s;
    }
  }

  pushCurrent();
  return chunks;
}

function scoreVoice(voice: SpeechSynthesisVoice, language: 'vi' | 'en'): number {
  const name = voice.name.toLowerCase();
  const lang = voice.lang.toLowerCase();
  let score = 0;

  // Priority 1: Natural / Neural / Online / Edge Vietnamese voices
  if (/(natural|hoaimy|namminh|online|neural)/.test(name)) {
    score += 1000;
  }
  // Priority 2: Google / Apple high-quality voices
  if (/(google|linh|siri|samantha|ava|allison|daniel|karen)/.test(name)) {
    score += 500;
  }

  // Locale precision
  if (language === 'vi') {
    if (lang === 'vi-vn') score += 50;
    else if (lang.startsWith('vi')) score += 20;
  } else {
    if (lang === 'en-us') score += 50;
    else if (lang === 'en-gb') score += 40;
    else if (lang.startsWith('en')) score += 20;
  }

  return score;
}

export function getVoicesForLanguage(
  voices: SpeechSynthesisVoice[],
  language: 'vi' | 'en' = 'vi',
): SpeechSynthesisVoice[] {
  if (!voices || voices.length === 0) return [];
  const prefix = language === 'en' ? 'en' : 'vi';
  return voices
    .filter((v) => v.lang.toLowerCase().startsWith(prefix))
    .slice()
    .sort((a, b) => scoreVoice(b, language) - scoreVoice(a, language));
}

export function pickBestVoice(
  voices: SpeechSynthesisVoice[],
  language: 'vi' | 'en' = 'vi',
  preferredVoiceUri?: string | null,
): SpeechSynthesisVoice | null {
  const langVoices = getVoicesForLanguage(voices, language);
  if (preferredVoiceUri) {
    const matched = langVoices.find((v) => v.voiceURI === preferredVoiceUri);
    if (matched) return matched;
  }
  return langVoices[0] ?? null;
}

export function formatVoiceDisplayName(voice: SpeechSynthesisVoice): string {
  return voice.name
    .replace(/^Microsoft\s+/i, '')
    .replace(/\s*-\s*(Vietnamese|English).*$/i, '')
    .replace(/\s+Online\s*\(Natural\)/i, ' (Natural)')
    .trim();
}
