const CITATION_LINE_START_RE = /(^|\n)[ \t]*\[cite(?:_start|_end)?(?:\s*:[^\]]*)?\][ \t]*/gi;
const CITATION_TAG_RE = /\[cite(?:_start|_end)?(?:\s*:[^\]]*)?\]/gi;

/**
 * Strips Gemini Web / NotebookLM citation markers ([cite_start], [cite_end], [cite: ...])
 * and collapses leftover whitespace so questions and explanations stay clean.
 */
export function stripCitationTags(text: string): string {
  if (!text) return '';
  if (!/\[cite(?:_start|_end)?(?:\s*:[^\]]*)?\]/i.test(text)) {
    return text;
  }

  return text
    .replace(/\r\n/g, '\n')
    .replace(CITATION_LINE_START_RE, '$1')
    .replace(CITATION_TAG_RE, '')
    .replace(/[ \t]+([.,;:!?])/g, '$1')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Strips hidden HTML metadata comments (e.g. <!--PET_WRITING:...-->, <!--HNUE_REF_NOTE-->)
 * outside fenced/inline code blocks so raw markers never leak into rendered text.
 */
export function stripHtmlMetadataComments(text: string): string {
  if (!text || !text.includes('<!--')) return text || '';
  const segments = text.split(/(```[\s\S]*?```|`[^`\n]+`)/g);
  const cleaned = segments.map((seg, idx) =>
    idx % 2 === 1 ? seg : seg.replace(/<!--[\s\S]*?-->/g, ''),
  );
  return cleaned.join('').replace(/\n{3,}/g, '\n\n').trim();
}
