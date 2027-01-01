import katex from 'katex';
import 'katex/contrib/mhchem';
import { normalizeMathAndChem, stripCitationTags } from '../components/MathChemRenderer';
import {
  findGiveawayAbsoluteWords,
  hasGiveawayAbsoluteWord,
  serializeDraftQuestionForJson,
} from '../components/create-quiz/quizDraftHelpers';
import {
  getNormalizedCorrectIndices,
  getNormalizedShortAnswers,
  getTrueFalseSubLabel,
  hasVisualInQuestionOptions,
  TRUE_FALSE_MIN_SUB_ITEMS,
} from './scoring';
import type { DraftQuestion, Visibility } from '../types/database';

export type TroubleshootSeverity = 'error' | 'warning';

export type QuizLintKind =
  | 'latex'
  | 'structure'
  | 'duplicate_option'
  | 'duplicate_question'
  | 'prefix'
  | 'empty_option'
  | 'omr_short'
  | 'absolute_word'
  | 'ai_self_edit'
  | 'ai_self_talk_in_explanation'
  | 'short_answer_explanation_mismatch'
  | 'logic_contradiction'
  | 'missing_image'
  | 'metadata'
  | 'citation_garbage';

export type QuizTargetField =
  | 'title'
  | 'course'
  | 'passage'
  | 'content'
  | 'explanation'
  | `option-${number}`
  | `short-${number}`;

export interface QuizTroubleshootIssue {
  id: string;
  tempId: string;
  qIndex: number;
  severity: TroubleshootSeverity;
  kind: QuizLintKind;
  targetField?: QuizTargetField;
  optionIndex?: number;
  excerpt?: string;
  message: string;
  autoFixable?: boolean;
  autoFixType?:
    | 'strip_prefix'
    | 'clean_text'
    | 'balance_latex'
    | 'trim_trailing_empty_options'
    | 'remove_duplicate_question';
}

export type NoteLintKind =
  | 'latex'
  | 'markdown_table'
  | 'unclosed_block'
  | 'broken_link'
  | 'citation_garbage'
  | 'structure';

export interface NoteTroubleshootIssue {
  id: string;
  severity: TroubleshootSeverity;
  kind: NoteLintKind;
  target: 'summary' | 'content';
  line: number;
  startOffset: number;
  endOffset: number;
  excerpt?: string;
  message: string;
  autoFixable?: boolean;
}

const AI_SELF_TALK_ERROR_RE =
  /(?:ồ\s*khoan|khoan\s*đã|sửa\s*đề|đổi\s*đề|tốt\s*hơn\s*đổi|đổi\s*dữ\s*kiện|thay\s*đổi\s*dữ\s*kiện|chọn\s*lại\s*đề|viết\s*lại\s*đề|ta\s*viết\s*lại|không,\s*hãy\s*đổi|khớp\s*100%\s*số|\?\s*(?:Không,|Khoan|À\s*không|Nhầm|Chờ\s*đã|Ta\s*tính\s*lại|Thử\s*lại)|correct_index|thử\s*lại\s*với\s*đề)/i;
const AI_SELF_TALK_RHETORICAL_RE =
  /(?:có\s*phải|được\s*không|hay\s*là|vậy\s*nếu|như\s*vậy)[^.!?\n]{0,45}\?\s*(?:Không\b|Sai\b|Chưa\b|Khoan\b|Nhưng\b)/i;
const AI_SELF_TALK_WARN_RE =
  /(?:\bta\s+đổi\s+(?!dấu\b|chiều\b|đơn\s*vị\b|biến\b|cận\b|thứ\s*tự\b|hệ\s+trục\b|cơ\s*sở\b|vị\s*trí\b|chỗ\b|vai\s*trò\b)|kiểm\s*tra\s*làm\s*tròn|để\s*đẹp\s*nhất|hỏi\s*thẳng|để\s*số\s*đẹp)/i;
const EXPL_LOGIC_CONTRADICTION_RE =
  /(?:không\s*có\s*(?:đáp\s*án|phương\s*án)\s*(?:nào\s*)?đúng|đề\s*(?:bài\s*)?(?:bị\s*)?sai\b|câu\s*hỏi\s*(?:bị\s*)?(?:lỗi|sai)\b|sai\s*đề\s*(?:bài\b)?|đáp\s*án\s*(?:đều\s*)?sai\b)/i;
const EXPL_SCRATCHPAD_RETRY_RE =
  /(?:tính\s*lại|thử\s*lại|kiểm\s*tra\s*lại|nếu\s*đổi|nhưng\s*nếu|lại\s*ra\b|tuy\s*nhiên[^.\n]{0,30}=)/i;

function normalizeExplanationMathForNumericCheck(raw: string): string {
  return raw
    .normalize('NFC')
    .replace(/[\u2212\u2013\u2014]/g, '-')
    .replace(/\{\s*,\s*\}/g, '.')
    .replace(/\\(?:text|mathrm|mathbf)\{([^}]*)\}/g, '$1')
    .replace(/\$/g, ' ')
    .replace(/(\d),(\d)/g, '$1.$2');
}

function parseCanonicalShortNumber(raw: string): number | null {
  const norm = raw
    .normalize('NFC')
    .trim()
    .replace(/[\u2212\u2013\u2014]/g, '-')
    .replace(',', '.');
  if (!/^-?\d+(?:\.\d+)?$/.test(norm)) return null;
  const num = Number(norm);
  return Number.isFinite(num) ? num : null;
}

function shortAnswerMatchesNumber(acceptedList: string[], candidateNum: number): boolean {
  for (const ans of acceptedList) {
    const parsed = parseCanonicalShortNumber(ans);
    if (parsed !== null && Math.abs(parsed - candidateNum) <= 1e-6) {
      return true;
    }
  }
  return false;
}

function explanationContainsShortAnswer(normExplDot: string, acceptedList: string[]): boolean {
  for (const ans of acceptedList) {
    const dotAns = ans
      .normalize('NFC')
      .trim()
      .replace(/[\u2212\u2013\u2014]/g, '-')
      .replace(',', '.');
    if (!dotAns) continue;
    const escaped = dotAns.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(?<![0-9.-])${escaped}(?![0-9.])`, 'i');
    if (re.test(normExplDot)) return true;

    const targetNum = parseCanonicalShortNumber(dotAns);
    if (targetNum !== null) {
      const fracMatches = normExplDot.matchAll(/\\(?:d|c|t)?frac\{\s*(-?\d+(?:\.\d+)?)\s*\}\{\s*(-?\d+(?:\.\d+)?)\s*\}/g);
      for (const fm of fracMatches) {
        const num = Number(fm[1]);
        const den = Number(fm[2]);
        if (Number.isFinite(num) && Number.isFinite(den) && den !== 0 && Math.abs(num / den - targetNum) <= 1e-3) {
          return true;
        }
      }
    }
  }
  return false;
}

function extractShortConclusionCandidates(normExplDot: string): string[] {
  const candidates: string[] = [];
  const explicitRe =
    /(?:→\s*(?:kết\s*quả|đáp\s*số|đáp\s*án)|(?:kết\s*quả|đáp\s*số|đáp\s*án)\s*(?:cuối\s*cùng\s*)?(?:là|=|:))\s*(-?\d+(?:\.\d+)?)/gi;
  for (const m of normExplDot.matchAll(explicitRe)) {
    if (m[1]) candidates.push(m[1]);
  }
  if (candidates.length > 0) return candidates;

  const tail = normExplDot.slice(-140);
  const tailEqMatches = [...tail.matchAll(/=\s*(-?\d+(?:\.\d+)?)(?![0-9.])/g)];
  if (tailEqMatches.length > 0) {
    const lastEq = tailEqMatches[tailEqMatches.length - 1];
    if (lastEq[1]) candidates.push(lastEq[1]);
  }
  return candidates;
}

const QUESTION_CONTENT_PREFIX_RE = /^(?:(?:Câu|Bài|Question|Q)\s*\d+\s*[:.)\-–—]\s+)/i;
const MCQ_OPTION_PREFIX_RE = /^(?:\(?[A-F]\s*[.):\-–]\s+|\([A-F]\)\s+)/;
const TF_OPTION_PREFIX_RE = /^(?:\(?[a-j]\)\s+|[a-j][.):]\s+)/;
const CITATION_OR_BR_RE = /\[cite[^\]]*\]|<br\s*\/?>/i;

interface LineIndex {
  starts: number[];
}

function buildLineIndex(text: string): LineIndex {
  const starts = [0];
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === '\n') starts.push(i + 1);
  }
  return { starts };
}

function offsetToLine(index: LineIndex, offset: number): number {
  const starts = index.starts;
  let lo = 0;
  let hi = starts.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (starts[mid] <= offset) lo = mid + 1;
    else hi = mid - 1;
  }
  return Math.max(1, hi + 1);
}

function translateKatexError(rawMsg: string): string {
  const clean = rawMsg.replace(/^KaTeX parse error:\s*/i, '').trim();
  if (/Undefined control sequence/i.test(clean)) {
    const cmd = clean.match(/Undefined control sequence:\s*(\\[a-zA-Z]+)?/)?.[1];
    return cmd
      ? `Lệnh LaTeX không tồn tại (${cmd})`
      : 'Có lệnh LaTeX không tồn tại hoặc viết sai tên';
  }
  if (/Expected '\}'/i.test(clean)) {
    return "Thiếu dấu ngoặc nhọn đóng '}'";
  }
  if (/Missing \\right|Extra \\right/i.test(clean)) {
    return 'Cặp \\left ... \\right không khớp';
  }
  if (/No such environment|Mismatched/i.test(clean)) {
    return `Cấu trúc \\begin{...} / \\end{...} không khớp (${clean})`;
  }
  if (/Can't use function .* in math mode|math mode/i.test(clean)) {
    return `Sai cú pháp trong môi trường toán (${clean})`;
  }
  return clean;
}

function formatExcerpt(raw: string, maxLen = 72): string {
  const compact = raw.replace(/\s+/g, ' ').trim();
  if (compact.length <= maxLen) return compact;
  return `${compact.slice(0, maxLen - 1)}…`;
}

function countBracesBalance(expr: string): number {
  let depth = 0;
  for (let i = 0; i < expr.length; i += 1) {
    const ch = expr[i];
    if (ch === '\\') {
      i += 1; // skip escaped char like \{ or \}
      continue;
    }
    if (ch === '{') depth += 1;
    else if (ch === '}') depth -= 1;
  }
  return depth;
}

function validateFormulaWithKatex(formula: string, displayMode: boolean): string | null {
  const trimmed = formula.trim();
  if (!trimmed) return null;
  try {
    katex.renderToString(trimmed, {
      displayMode,
      throwOnError: true,
      strict: false,
      trust: true,
    });
    return null;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return translateKatexError(msg);
  }
}

export interface LatexFinding {
  line: number;
  startOffset: number;
  endOffset: number;
  excerpt: string;
  message: string;
  autoFixable: boolean;
}

/**
 * Inspects any Markdown + LaTeX string for real KaTeX / mhchem syntax errors,
 * unclosed delimiters ($...$, $$...$$, \(...\), \[...\]), and unbalanced braces.
 */
export function inspectLatexText(raw: string): LatexFinding[] {
  if (!raw) return [];
  const findings: LatexFinding[] = [];
  const lineIndex = buildLineIndex(raw);

  // Build masked code & raw SVG ranges so we ignore code samples and SVG illustrations (e.g. $15 price tags)
  const codeMask = new Uint8Array(raw.length);
  const codeRegex = /(```[\s\S]*?```|<svg\b[\s\S]*?<\/svg>|`[^`\n]+`)/gi;
  let cm: RegExpExecArray | null;
  while ((cm = codeRegex.exec(raw)) !== null) {
    for (let k = cm.index; k < cm.index + cm[0].length; k += 1) {
      codeMask[k] = 1;
    }
  }

  let i = 0;
  const n = raw.length;
  while (i < n) {
    if (codeMask[i]) {
      i += 1;
      continue;
    }
    if (raw[i] === '\\') {
      // Check \[ ... \] and \( ... \)
      if (raw[i + 1] === '[' || raw[i + 1] === '(') {
        const isDisplay = raw[i + 1] === '[';
        const closeSeq = isDisplay ? '\\]' : '\\)';
        const closeIdx = raw.indexOf(closeSeq, i + 2);
        if (closeIdx === -1) {
          findings.push({
            line: offsetToLine(lineIndex, i),
            startOffset: i,
            endOffset: Math.min(n, i + 40),
            excerpt: formatExcerpt(raw.slice(i, i + 60)),
            message: `Thiếu cặp đóng ${closeSeq} cho công thức bắt đầu bằng \\${isDisplay ? '[' : '('}`,
            autoFixable: false,
          });
          break;
        }
        const inner = raw.slice(i + 2, closeIdx);
        const katexErr = validateFormulaWithKatex(inner, isDisplay);
        if (katexErr) {
          findings.push({
            line: offsetToLine(lineIndex, i),
            startOffset: i,
            endOffset: closeIdx + 2,
            excerpt: formatExcerpt(raw.slice(i, closeIdx + 2)),
            message: katexErr,
            autoFixable: canSafelyBalanceFormula(inner, isDisplay),
          });
        }
        i = closeIdx + 2;
        continue;
      }
      i += 2;
      continue;
    }

    if (raw[i] === '$') {
      const isDouble = raw[i + 1] === '$';
      const delimLen = isDouble ? 2 : 1;
      let j = i + delimLen;
      let foundClose = -1;
      while (j < n) {
        if (codeMask[j]) {
          j += 1;
          continue;
        }
        if (raw[j] === '\\') {
          j += 2;
          continue;
        }
        if (isDouble) {
          if (raw[j] === '$' && raw[j + 1] === '$') {
            foundClose = j;
            break;
          }
        } else {
          if (raw[j] === '$' && raw[j + 1] !== '$') {
            foundClose = j;
            break;
          }
          // Single-dollar inline math should generally not span blank lines
          if (raw[j] === '\n' && raw[j + 1] === '\n') {
            break;
          }
        }
        j += 1;
      }

      if (foundClose === -1) {
        const snipEnd = Math.min(n, i + (isDouble ? 80 : 60));
        const hasSingleTrailingFix = !isDouble && raw.slice(i + 1).indexOf('$') === -1;
        findings.push({
          line: offsetToLine(lineIndex, i),
          startOffset: i,
          endOffset: snipEnd,
          excerpt: formatExcerpt(raw.slice(i, snipEnd)),
          message: isDouble
            ? 'Khối công thức $$...$$ chưa đóng cặp'
            : 'Dấu $ công thức bị lẻ (chưa đóng cặp $...$)',
          autoFixable: isDouble || hasSingleTrailingFix,
        });
        break;
      }

      const inner = raw.slice(i + delimLen, foundClose);
      const katexErr = validateFormulaWithKatex(inner, isDouble);
      if (katexErr) {
        findings.push({
          line: offsetToLine(lineIndex, i),
          startOffset: i,
          endOffset: foundClose + delimLen,
          excerpt: formatExcerpt(raw.slice(i, foundClose + delimLen)),
          message: katexErr,
          autoFixable: canSafelyBalanceFormula(inner, isDouble),
        });
      }
      i = foundClose + delimLen;
      continue;
    }

    i += 1;
  }

  // Also test normalized bare \ce{...} / \pu{...} outside explicit math blocks
  if (findings.length === 0 && /\\(?:ce|pu)\{/.test(raw)) {
    const normalized = normalizeMathAndChem(raw, true);
    if (normalized !== raw) {
      const normalizedFindings = inspectLatexText(normalized);
      for (const nf of normalizedFindings) {
        findings.push({
          ...nf,
          line: 1,
          startOffset: 0,
          endOffset: Math.min(n, 80),
          autoFixable: false,
        });
      }
    }
  }

  return findings;
}

function canSafelyBalanceFormula(inner: string, displayMode: boolean): boolean {
  const diff = countBracesBalance(inner);
  if (diff === 1) {
    return validateFormulaWithKatex(`${inner}}`, displayMode) === null;
  }
  return false;
}

function trySafeBalanceSingleLatexText(raw: string): string {
  if (!raw) return raw;
  let out = raw;

  // Normalize \( ... \) and \[ ... \] to $ / $$ if valid
  out = out.replace(/\\\(([^$\n]+?)\\\)/g, (_m, inner: string) => `$${inner.trim()}$`);

  // Fix 1 missing closing '}' inside $...$ / $$...$$ ONLY if KaTeX passes after fixing
  out = out.replace(/\$\$([\s\S]+?)\$\$|\$([^$\n]+?)\$/g, (full, dbl: string | undefined, sgl: string | undefined) => {
    const isDouble = dbl !== undefined;
    const inner = (isDouble ? dbl : sgl) ?? '';
    if (!validateFormulaWithKatex(inner, isDouble)) return full;
    const diff = countBracesBalance(inner);
    if (diff > 0 && diff <= 2) {
      const fixedInner = `${inner}${'}'.repeat(diff)}`;
      if (validateFormulaWithKatex(fixedInner, isDouble) === null) {
        return isDouble ? `$$${fixedInner}$$` : `$${fixedInner}$`;
      }
    }
    return full;
  });

  // If odd single $ remains and line ends right after math text without closing $, append $ ONLY if KaTeX passes
  const unescaped = out.replace(/\\\$/g, '').replace(/\$\$/g, '');
  const singleDollars = (unescaped.match(/\$/g) || []).length;
  if (singleDollars % 2 !== 0) {
    const lastIdx = out.lastIndexOf('$');
    if (lastIdx >= 0 && out[lastIdx + 1] !== '$') {
      const candidateInner = out.slice(lastIdx + 1).trimEnd();
      if (candidateInner.length > 0 && candidateInner.length <= 120 && !candidateInner.includes('\n')) {
        if (validateFormulaWithKatex(candidateInner, false) === null) {
          const trailingSpace = out.slice(lastIdx + 1 + candidateInner.length);
          out = `${out.slice(0, lastIdx + 1)}${candidateInner}$${trailingSpace}`;
        }
      }
    }
  }

  return out;
}

function cleanSafeTextString(raw: string): string {
  if (!raw) return raw;
  return stripCitationTags(raw.normalize('NFC'))
    .replace(/\r\n/g, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .trim();
}

export function formatQuizIssuePromptForAI(
  question: DraftQuestion,
  qIndex: number,
  issue: QuizTroubleshootIssue,
): string {
  const payload = JSON.stringify(serializeDraftQuestionForJson(question), null, 2);
  return [
    `Tôi đang gặp lỗi ở Câu ${qIndex + 1} trên HNUE Quiz:`,
    `- Mô tả lỗi: ${issue.message}${issue.excerpt ? `\n- Đoạn lỗi: ${issue.excerpt}` : ''}`,
    `Hãy sửa giúp tôi JSON câu hỏi dưới đây cho đúng chuẩn (giữ nguyên cấu trúc JSON gốc, đảm bảo mọi công thức LaTeX/mhchem hợp lệ trong $...$ hoặc $$...$$, không thêm chữ ngoài JSON):`,
    '```json',
    payload,
    '```',
  ].join('\n');
}

export function lintQuizDraftDetailed(params: {
  title: string;
  courseId: string;
  questions: DraftQuestion[];
  visibility?: Visibility;
}): QuizTroubleshootIssue[] {
  const { title, courseId, questions } = params;
  const issues: QuizTroubleshootIssue[] = [];

  if (!title.trim()) {
    issues.push({
      id: 'quiz-missing-title',
      tempId: 'quiz',
      qIndex: -1,
      severity: 'error',
      kind: 'metadata',
      targetField: 'title',
      message: 'Bộ đề chưa có Tiêu đề — hãy nhập tên bộ đề trước khi lưu.',
    });
  }

  if (!courseId.trim()) {
    issues.push({
      id: 'quiz-missing-course',
      tempId: 'quiz',
      qIndex: -1,
      severity: 'warning',
      kind: 'metadata',
      targetField: 'course',
      message: 'Bộ đề chưa chọn Học phần.',
    });
  }

  if (questions.length >= 5) {
    const emptyExplCount = questions.filter((q) => !(q.explanation || '').trim()).length;
    if (emptyExplCount > questions.length * 0.5) {
      issues.push({
        id: 'quiz-many-missing-explanations',
        tempId: 'quiz',
        qIndex: -1,
        severity: 'warning',
        kind: 'metadata',
        message: `Hơn nửa số câu (${emptyExplCount}/${questions.length} câu) chưa có giải thích chi tiết.`,
      });
    }
  }

  const seenQuestions = new Map<string, number>();

  questions.forEach((q, idx) => {
    const qNum = idx + 1;
    const baseKey = `${q.tempId}-${idx}`;
    const isWritingPromptReady =
      q.question_type === 'writing' && (q.passage || '').trim().length >= 12;

    // 1. Empty question content
    if (!q.content?.trim() && !isWritingPromptReady) {
      issues.push({
        id: `${baseKey}-empty-content`,
        tempId: q.tempId,
        qIndex: idx,
        severity: 'error',
        kind: 'structure',
        targetField: 'content',
        message: `Câu ${qNum}: Chưa nhập nội dung câu hỏi.`,
      });
    } else {
      // 2. Duplicate question detection (normalize prefix + spaces)
      const normContent = q.content
        .replace(QUESTION_CONTENT_PREFIX_RE, '')
        .trim()
        .replace(/\s+/g, ' ')
        .toLowerCase();
      if (normContent.length >= 8) {
        const firstIdx = seenQuestions.get(normContent);
        if (firstIdx !== undefined) {
          issues.push({
            id: `${baseKey}-dup-q`,
            tempId: q.tempId,
            qIndex: idx,
            severity: 'warning',
            kind: 'duplicate_question',
            targetField: 'content',
            excerpt: formatExcerpt(q.content),
            message: `Câu ${qNum} trùng nội dung với Câu ${firstIdx + 1}.`,
            autoFixable: false,
            autoFixType: 'remove_duplicate_question',
          });
        } else {
          seenQuestions.set(normContent, idx);
        }
      }

      // 3. Leading prefix "Câu 1:" on question content
      if (QUESTION_CONTENT_PREFIX_RE.test(q.content.trimStart())) {
        issues.push({
          id: `${baseKey}-content-prefix`,
          tempId: q.tempId,
          qIndex: idx,
          severity: 'warning',
          kind: 'prefix',
          targetField: 'content',
          excerpt: formatExcerpt(q.content, 40),
          message: `Câu ${qNum} (Nội dung): Dính tiền tố đánh số thừa (VD: "Câu ${qNum}: ").`,
          autoFixable: true,
          autoFixType: 'strip_prefix',
        });
      }
    }

    // 4. Garbage tags ([cite: ...], <br>) across fields
    const textFieldsForGarbage: Array<{ label: string; field: QuizTargetField; val?: string }> = [
      { label: 'Đoạn văn', field: 'passage', val: q.passage },
      { label: 'Nội dung', field: 'content', val: q.content },
      { label: 'Giải thích', field: 'explanation', val: q.explanation },
      ...q.options.map((o, oIdx) => ({
        label: `Phương án ${String.fromCharCode(65 + oIdx)}`,
        field: `option-${oIdx}` as QuizTargetField,
        val: o,
      })),
    ];
    for (const tf of textFieldsForGarbage) {
      if (tf.val && CITATION_OR_BR_RE.test(tf.val)) {
        issues.push({
          id: `${baseKey}-garbage-${tf.field}`,
          tempId: q.tempId,
          qIndex: idx,
          severity: 'warning',
          kind: 'citation_garbage',
          targetField: tf.field,
          excerpt: formatExcerpt(tf.val),
          message: `Câu ${qNum} (${tf.label}): Chứa thẻ rác [cite:...] hoặc <br> thô.`,
          autoFixable: true,
          autoFixType: 'clean_text',
        });
      }
    }

    // 5. Real KaTeX + mhchem syntax validation across passage, content, options, explanation
    const latexFields: Array<{
      label: string;
      field: QuizTargetField;
      optionIndex?: number;
      val?: string;
    }> = [
      { label: 'Đoạn văn', field: 'passage', val: q.passage },
      { label: 'Nội dung', field: 'content', val: q.content },
      ...q.options.map((opt, oIdx) => ({
        label:
          q.question_type === 'true_false'
            ? `ý ${getTrueFalseSubLabel(oIdx)})`
            : `Phương án ${String.fromCharCode(65 + oIdx)}`,
        field: `option-${oIdx}` as QuizTargetField,
        optionIndex: oIdx,
        val: opt,
      })),
      { label: 'Giải thích', field: 'explanation', val: q.explanation },
    ];

    for (const lf of latexFields) {
      if (!lf.val) continue;
      const findings = inspectLatexText(lf.val);
      findings.forEach((f, fIdx) => {
        issues.push({
          id: `${baseKey}-latex-${lf.field}-${fIdx}`,
          tempId: q.tempId,
          qIndex: idx,
          severity: 'error',
          kind: 'latex',
          targetField: lf.field,
          optionIndex: lf.optionIndex,
          excerpt: f.excerpt,
          message: `Câu ${qNum} (${lf.label}): Lỗi LaTeX — ${f.message}`,
          autoFixable: f.autoFixable,
          autoFixType: f.autoFixable ? 'balance_latex' : undefined,
        });
      });
    }

    // 6. AI self-talk / self-edit / scratchpad leak & logic check in explanation
    const explText = q.explanation || '';
    const qType = q.question_type || 'mcq';
    const aiSelfTalkErrorMatch =
      explText.match(AI_SELF_TALK_ERROR_RE) || explText.match(AI_SELF_TALK_RHETORICAL_RE);
    const aiSelfTalkWarnMatch = aiSelfTalkErrorMatch
      ? null
      : explText.match(AI_SELF_TALK_WARN_RE);
    if (aiSelfTalkErrorMatch || aiSelfTalkWarnMatch) {
      const matchedPhrase = (aiSelfTalkErrorMatch || aiSelfTalkWarnMatch)![0].trim();
      issues.push({
        id: `${baseKey}-ai-self-talk`,
        tempId: q.tempId,
        qIndex: idx,
        severity: aiSelfTalkErrorMatch ? 'error' : 'warning',
        kind: 'ai_self_talk_in_explanation',
        targetField: 'explanation',
        excerpt: matchedPhrase,
        message: `Câu ${qNum} (Giải thích): Phát hiện dấu hiệu AI tự nhẩm/sửa đề giữa chừng ("${matchedPhrase}") — cần kiểm tra lại đề bài và viết gọn lời giải.`,
      });
    }

    const explContradictionMatch = explText.match(EXPL_LOGIC_CONTRADICTION_RE);
    if (explContradictionMatch) {
      issues.push({
        id: `${baseKey}-logic-contradiction`,
        tempId: q.tempId,
        qIndex: idx,
        severity: 'error',
        kind: 'logic_contradiction',
        targetField: 'explanation',
        excerpt: explContradictionMatch[0].trim(),
        message: `Câu ${qNum} (Giải thích): Phát hiện mâu thuẫn logic ("${explContradictionMatch[0].trim()}") — cần rà soát lại đề và đáp án.`,
      });
    } else if (
      (qType === 'mcq' || qType === 'multi_select' || qType === 'dropdown_match') &&
      explText.length > 900
    ) {
      const normExpl = normalizeExplanationMathForNumericCheck(explText);
      const concludedNums = new Set(
        [
          ...normExpl.matchAll(
            /(?:→\s*(?:kết\s*quả|đáp\s*số|đáp\s*án)|(?:kết\s*quả|đáp\s*số|đáp\s*án)\s*(?:là|=|:))\s*(-?\d+(?:\.\d+)?)/gi,
          ),
        ].map((m) => m[1]),
      );
      const eqCount = [...normExpl.matchAll(/=\s*-?\d+(?:\.\d+)?/g)].length;
      const hasRetryTone = EXPL_SCRATCHPAD_RETRY_RE.test(explText);
      if (concludedNums.size >= 2 || (eqCount >= 6 && hasRetryTone)) {
        issues.push({
          id: `${baseKey}-logic-scratchpad`,
          tempId: q.tempId,
          qIndex: idx,
          severity: 'warning',
          kind: 'logic_contradiction',
          targetField: 'explanation',
          excerpt: formatExcerpt(explText, 120),
          message: `Câu ${qNum} (Giải thích): Lời giải dài bất thường (${explText.length} ký tự) và chứa nhiều phép tính/kết luận dễ mâu thuẫn — nên kiểm tra lại tính nhất quán với đáp án.`,
        });
      }
    }

    // 6b. Missing required image flagged by AI / JSON import
    if (q.needs_image && !q.image_url?.trim() && !hasVisualInQuestionOptions(q)) {
      const hint = q.image_hint?.trim();
      issues.push({
        id: `${baseKey}-missing-image`,
        tempId: q.tempId,
        qIndex: idx,
        severity: 'warning',
        kind: 'missing_image',
        targetField: 'content',
        excerpt: hint || undefined,
        message: `Câu ${qNum}: Cần bổ sung hình ảnh từ đề gốc${hint ? ` (${hint})` : ''}.`,
      });
    }

    // 7. Type-specific checks

    if (qType === 'writing') {
      if (!q.passage?.trim()) {
        issues.push({
          id: `${baseKey}-writing-empty-prompt`,
          tempId: q.tempId,
          qIndex: idx,
          severity: 'warning',
          kind: 'structure',
          targetField: 'passage',
          message: `Câu ${qNum} (Writing): Nên nhập đề bài / email / ghi chú / opening sentence vào khung Đề bài / Passage.`,
        });
      }
    } else if (qType === 'mcq' || qType === 'multi_select') {
      // Option prefix "A.", "B)"
      q.options.forEach((opt, oIdx) => {
        if (MCQ_OPTION_PREFIX_RE.test(opt.trimStart())) {
          issues.push({
            id: `${baseKey}-opt-prefix-${oIdx}`,
            tempId: q.tempId,
            qIndex: idx,
            severity: 'warning',
            kind: 'prefix',
            targetField: `option-${oIdx}`,
            optionIndex: oIdx,
            excerpt: formatExcerpt(opt, 40),
            message: `Câu ${qNum}: Phương án ${String.fromCharCode(65 + oIdx)} bị dính tiền tố "${opt.trimStart().slice(0, 3)}" thừa.`,
            autoFixable: true,
            autoFixType: 'strip_prefix',
          });
        }
      });

      // Gap empty option (empty option followed by non-empty option)
      let seenNonEmptyAfter = false;
      for (let oIdx = q.options.length - 1; oIdx >= 0; oIdx -= 1) {
        const hasVal = q.options[oIdx].trim().length > 0;
        if (hasVal) {
          seenNonEmptyAfter = true;
        } else if (seenNonEmptyAfter) {
          issues.push({
            id: `${baseKey}-empty-gap-${oIdx}`,
            tempId: q.tempId,
            qIndex: idx,
            severity: 'warning',
            kind: 'empty_option',
            targetField: `option-${oIdx}`,
            optionIndex: oIdx,
            message: `Câu ${qNum}: Phương án ${String.fromCharCode(65 + oIdx)} đang bị bỏ trống xen giữa.`,
          });
        }
      }

      // Trailing empty slots on multi_select (> 2 items)
      if (
        qType === 'multi_select' &&
        q.options.length > 2 &&
        q.options[q.options.length - 1].trim() === ''
      ) {
        issues.push({
          id: `${baseKey}-trailing-empty`,
          tempId: q.tempId,
          qIndex: idx,
          severity: 'warning',
          kind: 'empty_option',
          targetField: `option-${q.options.length - 1}`,
          optionIndex: q.options.length - 1,
          message: `Câu ${qNum} (Chọn nhiều): Có phương án trống thừa ở cuối danh sách.`,
          autoFixable: true,
          autoFixType: 'trim_trailing_empty_options',
        });
      }

      // Duplicate non-empty options
      const seenOpts = new Map<string, number>();
      q.options.forEach((opt, oIdx) => {
        const norm = opt.trim().replace(/\s+/g, ' ').toLowerCase();
        if (!norm) return;
        const prevIdx = seenOpts.get(norm);
        if (prevIdx !== undefined) {
          issues.push({
            id: `${baseKey}-dup-opt-${oIdx}`,
            tempId: q.tempId,
            qIndex: idx,
            severity: 'warning',
            kind: 'duplicate_option',
            targetField: `option-${oIdx}`,
            optionIndex: oIdx,
            message: `Câu ${qNum}: Phương án ${String.fromCharCode(65 + prevIdx)} và ${String.fromCharCode(65 + oIdx)} bị trùng nội dung.`,
          });
        } else {
          seenOpts.set(norm, oIdx);
        }
      });

      const nonEmptyCount = q.options.filter((o) => o.trim().length > 0).length;
      if (nonEmptyCount < 2) {
        issues.push({
          id: `${baseKey}-few-options`,
          tempId: q.tempId,
          qIndex: idx,
          severity: 'error',
          kind: 'structure',
          targetField: 'option-0',
          optionIndex: 0,
          message: `Câu ${qNum}: Cần ít nhất 2 phương án có nội dung.`,
        });
      }

      if (qType === 'multi_select') {
        const validCorrect = getNormalizedCorrectIndices({
          correct_indices: q.correct_indices,
          options: q.options,
        });
        const nonEmptyCorrect = validCorrect.filter((ci) => (q.options[ci] || '').trim().length > 0);
        if (nonEmptyCorrect.length === 0) {
          issues.push({
            id: `${baseKey}-multi-no-correct`,
            tempId: q.tempId,
            qIndex: idx,
            severity: 'error',
            kind: 'structure',
            targetField: 'option-0',
            optionIndex: 0,
            message: `Câu ${qNum} (Chọn nhiều): Chưa có đáp án đúng nào (hoặc đáp án đang trỏ vào ô trống).`,
          });
        }
      } else {
        const correctOpt = q.options[q.correct_index] ?? '';
        if (!correctOpt.trim()) {
          issues.push({
            id: `${baseKey}-mcq-empty-correct`,
            tempId: q.tempId,
            qIndex: idx,
            severity: 'error',
            kind: 'structure',
            targetField: `option-${Math.max(0, q.correct_index)}`,
            optionIndex: Math.max(0, q.correct_index),
            message: `Câu ${qNum}: Đáp án đúng (${String.fromCharCode(65 + Math.max(0, q.correct_index))}) đang trỏ vào ô trống.`,
          });
        }
        const correctHasAbsolute = hasGiveawayAbsoluteWord(correctOpt);
        if (!correctHasAbsolute) {
          q.options.forEach((opt, oIdx) => {
            if (oIdx === q.correct_index) return;
            const matchedWords = findGiveawayAbsoluteWords(opt);
            if (matchedWords.length > 0) {
              issues.push({
                id: `${baseKey}-abs-${oIdx}`,
                tempId: q.tempId,
                qIndex: idx,
                severity: 'warning',
                kind: 'absolute_word',
                targetField: `option-${oIdx}`,
                optionIndex: oIdx,
                message: `Câu ${qNum}: Phương án ${String.fromCharCode(65 + oIdx)} có từ tuyệt đối ("${matchedWords.join('", "')}") dễ lộ đáp án sai.`,
              });
            }
          });
        }
      }
    } else if (qType === 'true_false') {
      if (q.options.length < TRUE_FALSE_MIN_SUB_ITEMS) {
        issues.push({
          id: `${baseKey}-tf-min-items`,
          tempId: q.tempId,
          qIndex: idx,
          severity: 'error',
          kind: 'structure',
          targetField: 'content',
          message: `Câu ${qNum} (Đúng/Sai): Cần tối thiểu ${TRUE_FALSE_MIN_SUB_ITEMS} ý.`,
        });
      }
      q.options.forEach((opt, oIdx) => {
        const subLbl = getTrueFalseSubLabel(oIdx);
        if (!opt.trim()) {
          issues.push({
            id: `${baseKey}-tf-empty-${oIdx}`,
            tempId: q.tempId,
            qIndex: idx,
            severity: 'error',
            kind: 'empty_option',
            targetField: `option-${oIdx}`,
            optionIndex: oIdx,
            message: `Câu ${qNum} (Đúng/Sai): Ý ${subLbl}) đang để trống.`,
          });
        } else if (TF_OPTION_PREFIX_RE.test(opt.trimStart())) {
          issues.push({
            id: `${baseKey}-tf-prefix-${oIdx}`,
            tempId: q.tempId,
            qIndex: idx,
            severity: 'warning',
            kind: 'prefix',
            targetField: `option-${oIdx}`,
            optionIndex: oIdx,
            message: `Câu ${qNum} (Đúng/Sai): Ý ${subLbl}) bị dính ký hiệu tiền tố thừa.`,
            autoFixable: true,
            autoFixType: 'strip_prefix',
          });
        }
      });
    } else if (qType === 'dropdown_match') {
      const items = q.match_items ?? [];
      if (items.length < 2) {
        issues.push({
          id: `${baseKey}-dd-min`,
          tempId: q.tempId,
          qIndex: idx,
          severity: 'error',
          kind: 'structure',
          targetField: 'content',
          message: `Câu ${qNum} (Dropdown): Cần ít nhất 2 dòng ghép nối.`,
        });
      }
      items.forEach((m, mIdx) => {
        for (const f of inspectLatexText(m.label)) {
          issues.push({
            id: `${baseKey}-dd-latex-${mIdx}`,
            tempId: q.tempId,
            qIndex: idx,
            severity: 'error',
            kind: 'latex',
            excerpt: f.excerpt,
            message: `Câu ${qNum} (Dropdown dòng ${mIdx + 1}): Lỗi LaTeX — ${f.message}`,
          });
        }
        const cleanChoices = Array.isArray(m.choices)
          ? m.choices.map((c) => c.trim()).filter(Boolean)
          : [];
        if (!m.label.trim() || cleanChoices.length < 2 || !cleanChoices.includes(m.answer.trim())) {
          issues.push({
            id: `${baseKey}-dd-invalid-${mIdx}`,
            tempId: q.tempId,
            qIndex: idx,
            severity: 'error',
            kind: 'structure',
            message: `Câu ${qNum} (Dropdown dòng ${mIdx + 1}): Thiếu nhãn, ít hơn 2 lựa chọn hoặc đáp án đúng không nằm trong danh sách.`,
          });
        }
      });
    } else if (qType === 'short_answer') {
      const normalizedList = getNormalizedShortAnswers({ short_answers: q.short_answers });
      if (normalizedList.length === 0) {
        issues.push({
          id: `${baseKey}-short-empty`,
          tempId: q.tempId,
          qIndex: idx,
          severity: 'error',
          kind: 'structure',
          targetField: 'short-0',
          message: `Câu ${qNum} (Trả lời ngắn): Chưa nhập đáp án chuẩn nào.`,
        });
      } else {
        const canonical = normalizedList[0];
        const isEnglishShortContext =
          /```audio\b/i.test(q.passage || '') ||
          /[a-zA-Z]/.test(canonical) ||
          (!/[\u00C0-\u1EF9]/.test(q.content || '') && /[a-zA-Z]{3,}/.test(q.content || ''));
        if (!isEnglishShortContext && (canonical.length > 4 || !/^-?[0-9]+(?:,[0-9]+)?$/.test(canonical))) {
          issues.push({
            id: `${baseKey}-short-omr`,
            tempId: q.tempId,
            qIndex: idx,
            severity: 'warning',
            kind: 'omr_short',
            targetField: 'short-0',
            message: `Câu ${qNum} (Trả lời ngắn): Đáp án "${canonical}" vượt quá 4 ký tự hoặc chứa ký tự ngoài {0..9, -, ,} (không tô được trên phiếu OMR).`,
          });
        }
        if (normalizedList.length > 4) {
          issues.push({
            id: `${baseKey}-short-variants`,
            tempId: q.tempId,
            qIndex: idx,
            severity: 'warning',
            kind: 'omr_short',
            targetField: 'short-0',
            message: `Câu ${qNum} (Trả lời ngắn): Có quá nhiều biến thể đáp án (${normalizedList.length}), nên rút gọn các dạng tương đương.`,
          });
        }
        if (!isEnglishShortContext && explText.trim().length > 0) {
          const normExplDot = normalizeExplanationMathForNumericCheck(explText);
          const conclusions = extractShortConclusionCandidates(normExplDot);
          const conflictingConclusion = conclusions.find((c) => {
            const num = parseCanonicalShortNumber(c);
            return num !== null && !shortAnswerMatchesNumber(normalizedList, num);
          });
          const hasAnswerInExpl = explanationContainsShortAnswer(normExplDot, normalizedList);
          if (conflictingConclusion) {
            issues.push({
              id: `${baseKey}-short-expl-mismatch`,
              tempId: q.tempId,
              qIndex: idx,
              severity: 'error',
              kind: 'short_answer_explanation_mismatch',
              targetField: 'explanation',
              excerpt: `${conflictingConclusion} ≠ ${canonical}`,
              message: `Câu ${qNum} (Trả lời ngắn): Phần Giải thích chốt kết quả "${conflictingConclusion.replace('.', ',')}" nhưng đáp án chuẩn đang lưu là "${canonical}".`,
            });
          } else if (!hasAnswerInExpl) {
            issues.push({
              id: `${baseKey}-short-expl-missing-ans`,
              tempId: q.tempId,
              qIndex: idx,
              severity: 'warning',
              kind: 'short_answer_explanation_mismatch',
              targetField: 'explanation',
              excerpt: canonical,
              message: `Câu ${qNum} (Trả lời ngắn): Không thấy giá trị đáp án "${canonical}" xuất hiện trong Giải thích — cần rà lại bước tính cuối.`,
            });
          }
        }
      }
    }
  });

  return issues;
}

/**
 * Applies safe, non-destructive fixes to DraftQuestion[] (prefix stripping, garbage tag cleanup,
 * balanced LaTeX recovery, and trimming trailing empty slots on multi_select).
 */
export function autoFixQuizQuestionsSafe(
  questions: DraftQuestion[],
  targetTempId?: string,
): { questions: DraftQuestion[]; fixCount: number } {
  let fixCount = 0;

  const nextQuestions = questions.map((q) => {
    if (targetTempId && q.tempId !== targetTempId) return q;

    let changed = false;
    const updated: DraftQuestion = {
      ...q,
      options: [...q.options],
    };

    // 1. Clean & strip prefix on content
    if (updated.content) {
      let nextContent = updated.content;
      if (CITATION_OR_BR_RE.test(nextContent)) {
        nextContent = cleanSafeTextString(nextContent);
      }
      const strippedContent = nextContent.trimStart().replace(QUESTION_CONTENT_PREFIX_RE, '');
      if (strippedContent !== nextContent && strippedContent.length > 0) {
        nextContent = strippedContent;
      }
      nextContent = trySafeBalanceSingleLatexText(nextContent);
      if (nextContent !== updated.content) {
        updated.content = nextContent;
        changed = true;
        fixCount += 1;
      }
    }

    // 2. Clean passage & explanation
    if (updated.passage) {
      let nextPassage = CITATION_OR_BR_RE.test(updated.passage)
        ? cleanSafeTextString(updated.passage)
        : updated.passage;
      nextPassage = trySafeBalanceSingleLatexText(nextPassage);
      if (nextPassage !== updated.passage) {
        updated.passage = nextPassage;
        changed = true;
        fixCount += 1;
      }
    }

    if (updated.explanation) {
      let nextExpl = CITATION_OR_BR_RE.test(updated.explanation)
        ? cleanSafeTextString(updated.explanation)
        : updated.explanation;
      nextExpl = trySafeBalanceSingleLatexText(nextExpl);
      if (nextExpl !== updated.explanation) {
        updated.explanation = nextExpl;
        changed = true;
        fixCount += 1;
      }
    }

    // 3. Options cleanup
    const isTf = updated.question_type === 'true_false';
    const isMulti = updated.question_type === 'multi_select';
    const prefixRe = isTf ? TF_OPTION_PREFIX_RE : MCQ_OPTION_PREFIX_RE;

    updated.options = updated.options.map((opt) => {
      if (!opt) return opt;
      let nextOpt = CITATION_OR_BR_RE.test(opt) ? cleanSafeTextString(opt) : opt;
      const withoutPrefix = nextOpt.trimStart().replace(prefixRe, '');
      if (withoutPrefix !== nextOpt && withoutPrefix.trim().length > 0) {
        nextOpt = withoutPrefix;
      }
      nextOpt = trySafeBalanceSingleLatexText(nextOpt);
      if (nextOpt !== opt) {
        changed = true;
        fixCount += 1;
      }
      return nextOpt;
    });

    // 4. Trim trailing empty slots for multi_select if length > 2
    if (isMulti && updated.options.length > 2) {
      const trimmedOpts = [...updated.options];
      while (trimmedOpts.length > 2 && trimmedOpts[trimmedOpts.length - 1].trim() === '') {
        trimmedOpts.pop();
      }
      if (trimmedOpts.length !== updated.options.length) {
        updated.options = trimmedOpts;
        const nextCorrectIndices = (updated.correct_indices ?? [0]).filter(
          (ci) => ci < trimmedOpts.length,
        );
        updated.correct_indices = nextCorrectIndices.length > 0 ? nextCorrectIndices : [0];
        updated.correct_index = updated.correct_indices[0] ?? 0;
        changed = true;
        fixCount += 1;
      }
    }

    return changed ? updated : q;
  });

  return { questions: nextQuestions, fixCount };
}

// =========================================================================
// Study Note Markdown + KaTeX Troubleshooter
// =========================================================================

function countTableColumns(line: string): number {
  const trimmed = line.trim();
  const core = trimmed.replace(/^\|/, '').replace(/\|$/, '');
  return core.split('|').length;
}

function isMarkdownTableSeparator(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes('|') || !trimmed.includes('-')) return false;
  const cells = trimmed.replace(/^\|/, '').replace(/\|$/, '').split('|');
  return cells.length >= 2 && cells.every((c) => /^\s*:?-{3,}:?\s*$/.test(c));
}

export function lintMarkdownNoteDetailed(params: {
  summary: string;
  content: string;
}): NoteTroubleshootIssue[] {
  const { summary, content } = params;
  const issues: NoteTroubleshootIssue[] = [];

  if (!summary.trim()) {
    issues.push({
      id: 'note-missing-summary',
      severity: 'warning',
      kind: 'structure',
      target: 'summary',
      line: 1,
      startOffset: 0,
      endOffset: 0,
      message: 'Chưa nhập mô tả ngắn (tóm tắt 1–2 câu cho thẻ bài viết).',
    });
  } else {
    for (const f of inspectLatexText(summary)) {
      issues.push({
        id: `note-summary-latex-${f.startOffset}`,
        severity: 'error',
        kind: 'latex',
        target: 'summary',
        line: 1,
        startOffset: f.startOffset,
        endOffset: f.endOffset,
        excerpt: f.excerpt,
        message: `Mô tả ngắn: Lỗi LaTeX — ${f.message}`,
        autoFixable: f.autoFixable,
      });
    }
    if (CITATION_OR_BR_RE.test(summary)) {
      issues.push({
        id: 'note-summary-garbage',
        severity: 'warning',
        kind: 'citation_garbage',
        target: 'summary',
        line: 1,
        startOffset: 0,
        endOffset: summary.length,
        excerpt: formatExcerpt(summary),
        message: 'Mô tả ngắn chứa thẻ rác [cite:...] hoặc <br>.',
        autoFixable: true,
      });
    }
  }

  // 1. Line-by-line scan for unclosed ``` code blocks & $$ math blocks, tables, links, garbage
  const lines = content.split('\n');
  let offset = 0;
  let openFence: { line: number; startOffset: number; len: number } | null = null;
  let openMathBlock: { line: number; startOffset: number; len: number } | null = null;
  let hasHeading = false;

  // Table state tracking
  let activeTableCols: number | null = null;

  for (let i = 0; i < lines.length; i += 1) {
    const lineText = lines[i];
    const lineNo = i + 1;
    const lineStart = offset;
    const lineEnd = offset + lineText.length;
    offset = lineEnd + 1;

    const trimmed = lineText.trim();

    if (/^```/.test(trimmed)) {
      activeTableCols = null;
      if (openFence) {
        openFence = null;
      } else {
        openFence = { line: lineNo, startOffset: lineStart, len: lineText.length };
      }
      continue;
    }

    if (openFence) continue;

    if (trimmed === '$$') {
      activeTableCols = null;
      if (openMathBlock) {
        openMathBlock = null;
      } else {
        openMathBlock = { line: lineNo, startOffset: lineStart, len: lineText.length };
      }
      continue;
    }

    if (/^#{2,3}\s+\S/.test(trimmed)) {
      hasHeading = true;
    }

    // Check AI garbage tags [cite:...] or <br>
    const garbageMatch = lineText.match(CITATION_OR_BR_RE);
    if (garbageMatch && garbageMatch.index !== undefined) {
      issues.push({
        id: `note-garbage-${lineNo}`,
        severity: 'warning',
        kind: 'citation_garbage',
        target: 'content',
        line: lineNo,
        startOffset: lineStart + garbageMatch.index,
        endOffset: lineStart + garbageMatch.index + garbageMatch[0].length,
        excerpt: garbageMatch[0],
        message: `Dòng ${lineNo}: Chứa thẻ rác "${garbageMatch[0]}" từ AI.`,
        autoFixable: true,
      });
    }

    // Broken Markdown links / images on this line: [...](...) missing ')' or empty URL
    const emptyUrlMatch = lineText.match(/!?\[[^\]]*\]\(\s*\)/);
    if (emptyUrlMatch && emptyUrlMatch.index !== undefined) {
      issues.push({
        id: `note-empty-link-${lineNo}`,
        severity: 'warning',
        kind: 'broken_link',
        target: 'content',
        line: lineNo,
        startOffset: lineStart + emptyUrlMatch.index,
        endOffset: lineStart + emptyUrlMatch.index + emptyUrlMatch[0].length,
        excerpt: formatExcerpt(emptyUrlMatch[0], 50),
        message: `Dòng ${lineNo}: Liên kết / ảnh Markdown bị rỗng đường dẫn URL.`,
      });
    } else {
      const unclosedLinkMatch = lineText.match(/!?\[[^\]\n]+\]\([^)\n]*$/);
      if (unclosedLinkMatch && unclosedLinkMatch.index !== undefined) {
        issues.push({
          id: `note-unclosed-link-${lineNo}`,
          severity: 'warning',
          kind: 'broken_link',
          target: 'content',
          line: lineNo,
          startOffset: lineStart + unclosedLinkMatch.index,
          endOffset: lineEnd,
          excerpt: formatExcerpt(unclosedLinkMatch[0], 50),
          message: `Dòng ${lineNo}: Liên kết / ảnh Markdown thiếu dấu đóng ')' ở cuối.`,
        });
      }
    }

    // Markdown table integrity outside math blocks
    if (!openMathBlock) {
      const looksLikeTableRow = /^\|/.test(trimmed);
      if (looksLikeTableRow) {
        const cols = countTableColumns(trimmed);
        if (!trimmed.endsWith('|')) {
          issues.push({
            id: `note-table-pipe-${lineNo}`,
            severity: 'error',
            kind: 'markdown_table',
            target: 'content',
            line: lineNo,
            startOffset: lineStart,
            endOffset: lineEnd,
            excerpt: formatExcerpt(trimmed, 60),
            message: `Dòng ${lineNo}: Dòng bảng Markdown thiếu dấu '|' ở cuối hàng.`,
            autoFixable: true,
          });
        }

        if (activeTableCols === null) {
          // Peek next line: only treat as table if current or next is separator
          const nextLine = lines[i + 1] ?? '';
          if (isMarkdownTableSeparator(nextLine)) {
            activeTableCols = cols;
          }
        } else if (cols !== activeTableCols) {
          issues.push({
            id: `note-table-cols-${lineNo}`,
            severity: 'error',
            kind: 'markdown_table',
            target: 'content',
            line: lineNo,
            startOffset: lineStart,
            endOffset: lineEnd,
            excerpt: formatExcerpt(trimmed, 60),
            message: `Dòng ${lineNo}: Bảng Markdown bị lệch số cột (${cols} cột, cần ${activeTableCols} cột theo tiêu đề).`,
          });
        }
      } else {
        activeTableCols = null;
      }
    }
  }

  if (openFence) {
    issues.push({
      id: `note-unclosed-fence-${openFence.line}`,
      severity: 'error',
      kind: 'unclosed_block',
      target: 'content',
      line: openFence.line,
      startOffset: openFence.startOffset,
      endOffset: openFence.startOffset + openFence.len,
      excerpt: '```',
      message: `Dòng ${openFence.line}: Khối \`\`\` mở nhưng chưa có \`\`\` đóng ở phía dưới.`,
      autoFixable: true,
    });
  }

  if (openMathBlock) {
    issues.push({
      id: `note-unclosed-math-${openMathBlock.line}`,
      severity: 'error',
      kind: 'unclosed_block',
      target: 'content',
      line: openMathBlock.line,
      startOffset: openMathBlock.startOffset,
      endOffset: openMathBlock.startOffset + openMathBlock.len,
      excerpt: '$$',
      message: `Dòng ${openMathBlock.line}: Khối công thức $$ mở nhưng chưa có $$ đóng ở phía dưới.`,
      autoFixable: true,
    });
  }

  // 2. Real KaTeX + mhchem validation across whole content
  for (const f of inspectLatexText(content)) {
    issues.push({
      id: `note-latex-${f.startOffset}`,
      severity: 'error',
      kind: 'latex',
      target: 'content',
      line: f.line,
      startOffset: f.startOffset,
      endOffset: f.endOffset,
      excerpt: f.excerpt,
      message: `Dòng ${f.line}: Lỗi LaTeX — ${f.message}`,
      autoFixable: f.autoFixable,
    });
  }

  // 3. Long note without headings
  if (content.trim().length > 1200 && !hasHeading) {
    issues.push({
      id: 'note-long-no-headings',
      severity: 'warning',
      kind: 'structure',
      target: 'content',
      line: 1,
      startOffset: 0,
      endOffset: Math.min(content.length, 60),
      message:
        'Bài viết khá dài (> 1.200 ký tự) nhưng chưa chia mục ## hoặc ### — nên thêm tiêu đề để tự tạo Mục lục.',
    });
  }

  return issues.sort((a, b) => {
    if (a.severity !== b.severity) return a.severity === 'error' ? -1 : 1;
    return a.line - b.line;
  });
}

export function autoFixMarkdownNoteSafe(params: {
  summary: string;
  content: string;
}): { summary: string; content: string; fixCount: number } {
  let fixCount = 0;

  let nextSummary = params.summary.normalize('NFC');
  if (CITATION_OR_BR_RE.test(nextSummary)) {
    nextSummary = cleanSafeTextString(nextSummary);
    fixCount += 1;
  }
  const balancedSummary = trySafeBalanceSingleLatexText(nextSummary);
  if (balancedSummary !== nextSummary) {
    nextSummary = balancedSummary;
    fixCount += 1;
  }

  let nextContent = stripCitationTags(params.content.normalize('NFC'))
    .replace(/\r\n/g, '\n')
    .replace(/<br\s*\/?>/gi, '\n');

  if (nextContent !== params.content) {
    fixCount += 1;
  }

  // Fix table rows missing trailing '|' outside fenced code blocks
  const lines = nextContent.split('\n');
  let inFence = false;
  let inMath = false;
  let openFenceFlag = false;
  let openMathFlag = false;

  const fixedLines = lines.map((line) => {
    const trimmed = line.trim();
    if (/^```/.test(trimmed)) {
      inFence = !inFence;
      openFenceFlag = inFence;
      return line;
    }
    if (inFence) return line;

    if (trimmed === '$$') {
      inMath = !inMath;
      openMathFlag = inMath;
      return line;
    }
    if (inMath) return line;

    if (/^\|/.test(trimmed) && !trimmed.endsWith('|')) {
      fixCount += 1;
      return `${line.trimEnd()} |`;
    }
    return line;
  });

  if (openMathFlag) {
    fixedLines.push('$$');
    fixCount += 1;
  }
  if (openFenceFlag) {
    fixedLines.push('```');
    fixCount += 1;
  }

  nextContent = fixedLines.join('\n');

  const balancedContent = trySafeBalanceSingleLatexText(nextContent);
  if (balancedContent !== nextContent) {
    nextContent = balancedContent;
    fixCount += 1;
  }

  return {
    summary: nextSummary,
    content: nextContent,
    fixCount,
  };
}
