const REF_NOTE_START = '<!--HNUE_REF_NOTE-->';
const REF_NOTE_END = '<!--/HNUE_REF_NOTE-->';
const REF_NOTE_BLOCK_RE = /<!--\s*HNUE_REF_NOTE\s*-->([\s\S]*?)<!--\s*\/\s*HNUE_REF_NOTE\s*-->/gi;

export const CHEMISTRY_REFERENCE_TEMPLATE =
  'Cho biết nguyên tử khối: H = 1; C = 12; N = 14; O = 16; Na = 23; Mg = 24; Al = 27; S = 32; Cl = 35,5; K = 39; Ca = 40; Fe = 56; Cu = 64; Zn = 65; Ag = 108; Ba = 137.\n' +
  'Các kí hiệu và chữ viết tắt: s: rắn; l: lỏng; g: khí; aq: dung dịch nước; xt: xúc tác; p: áp suất.';

export const PHYSICS_REFERENCE_TEMPLATE =
  'Các hằng số vật lí cơ bản: $R = 8{,}31\\text{ J/(mol}\\cdot\\text{K)}$; $N_A = 6{,}02\\cdot 10^{23}\\text{ mol}^{-1}$; $c = 3\\cdot 10^8\\text{ m/s}$; $e = 1{,}6\\cdot 10^{-19}\\text{ C}$; $g = 9{,}8\\text{ m/s}^2$; $h = 6{,}625\\cdot 10^{-34}\\text{ J}\\cdot\\text{s}$; $k = 1{,}38\\cdot 10^{-23}\\text{ J/K}$; $m_e = 9{,}1\\cdot 10^{-31}\\text{ kg}$; $1\\text{ u} = 931{,}5\\text{ MeV}/c^2$.';

export interface ParsedQuizDescription {
  cleanDescription: string;
  referenceNote: string;
}

/**
 * Separates user-facing short description from the embedded exam-wide reference note
 * (`<!--HNUE_REF_NOTE-->...<!--/HNUE_REF_NOTE-->`) without needing a DB schema change.
 */
export function parseQuizDescription(
  rawDescription?: string | null,
): ParsedQuizDescription {
  const raw = typeof rawDescription === 'string' ? rawDescription : '';
  if (!raw) {
    return { cleanDescription: '', referenceNote: '' };
  }

  const notes: string[] = [];
  const cleanRaw = raw.replace(REF_NOTE_BLOCK_RE, (_match, inner: string) => {
    const trimmedInner = String(inner ?? '').trim();
    if (trimmedInner) notes.push(trimmedInner);
    return '';
  });

  // Also strip dangling unclosed marker if ever truncated cleanly
  const unclosedIdx = cleanRaw.search(/<!--\s*HNUE_REF_NOTE\s*-->/i);
  const safeClean = (unclosedIdx >= 0 ? cleanRaw.slice(0, unclosedIdx) : cleanRaw)
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return {
    cleanDescription: safeClean,
    referenceNote: notes.join('\n\n').trim(),
  };
}

/**
 * Merges short description and exam-wide reference note back into the single `quizzes.description` field.
 */
export function composeQuizDescription(
  cleanDescription?: string | null,
  referenceNote?: string | null,
): string {
  const { cleanDescription: normalizedDesc, referenceNote: embeddedNote } =
    parseQuizDescription(cleanDescription);
  const cleanRef = (referenceNote ?? embeddedNote).trim();

  if (!cleanRef) {
    return normalizedDesc;
  }

  const block = `${REF_NOTE_START}\n${cleanRef}\n${REF_NOTE_END}`;
  return normalizedDesc ? `${normalizedDesc}\n\n${block}` : block;
}

/**
 * Detects whether a course belongs to Chemistry/Physics (or THPT Natural Sciences)
 * so quick-insert reference note buttons can be highlighted appropriately.
 */
export function detectReferenceTemplateSubject(
  course?: { code?: string | null; name?: string | null; category?: string | null } | null,
): { isChem: boolean; isPhysics: boolean; highlightTemplates: boolean } {
  const code = course?.code?.trim().toUpperCase() || '';
  const combined = `${code} ${course?.name || ''} ${course?.category || ''}`;
  const isChem =
    /^(?:CHEM|THPT-HOA)/.test(code) ||
    /h[oó]a\s*h[oọ]c|ho[aá]\s*h[oọ]c|h[oó]a\s+(?:đ[aạ]i\s*c[uư][oơ]ng|ph[aâ]n\s*t[ií]ch|v[oô]\s*c[oơ]|h[uữ]u\s*c[oơ]|l[yý])|\bkhtn\b/i.test(
      combined,
    );
  const isPhysics =
    /^(?:PHYS|THPT-LY)/.test(code) ||
    /v[aậ]t\s*l[iíý]|\bphysics\b/i.test(combined);
  return {
    isChem,
    isPhysics,
    highlightTemplates: isChem || isPhysics,
  };
}
