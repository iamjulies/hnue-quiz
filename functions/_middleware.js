import {
  ENGLISH_ORIGIN,
  THPT_ORIGIN,
  isEnglishHost,
  isThptHost,
  rewriteHtmlMeta,
} from './_og-helper.js';

export async function onRequest(context) {
  const url = new URL(context.request.url);
  if (url.hostname === 'hnue-quiz.pages.dev') {
    return Response.redirect(
      `https://hnue-quiz.iamjulies.id.vn${url.pathname}${url.search}`,
      301,
    );
  }

  const thpt = isThptHost(url.hostname);
  const english = !thpt && isEnglishHost(url.hostname);

  if (thpt || english) {
    const p = url.pathname;
    const isDynamicShareRoute =
      p.startsWith('/quiz/') ||
      p.startsWith('/notes/') ||
      p.startsWith('/collection/') ||
      p.startsWith('/arena/') ||
      p.startsWith('/u/') ||
      p.startsWith('/user/') ||
      p === '/og' ||
      p.startsWith('/assets/') ||
      /\.[a-z0-9]{2,6}$/i.test(p);

    if (!isDynamicShareRoute && context.request.method === 'GET') {
      const normalizedPath = p === '/' || p === '/homepage' ? '' : p;
      if (english) {
        return rewriteHtmlMeta(context, {
          brand: 'english',
          title: 'Eng Quiz — Luyện Thi Tiếng Anh Quốc Tế (PET • TOEIC • VSTEP • IELTS)',
          description:
            'Nền tảng luyện thi chứng chỉ Tiếng Anh Quốc tế miễn phí: Cambridge PET (B1), TOEIC Reading (Part 5–7), VSTEP (B1–C1), IELTS Reading & Ngữ pháp nâng cao.',
          url: `${ENGLISH_ORIGIN}${normalizedPath}`,
          imageUrl: `${url.origin}/og?type=home&brand=english`,
        });
      }
      return rewriteHtmlMeta(context, {
        brand: 'thpt',
        title: 'THPT Quiz — Ôn Thi Tốt Nghiệp THPT 2025+ (GDPT 2018)',
        description:
          'Nền tảng ôn thi Tốt nghiệp THPT Quốc gia 2025+ miễn phí. 11 môn GDPT 2018 (Lớp 10, 11, 12 & THPTQG), đề minh họa 3 phần chuẩn Bộ GD&ĐT, tính điểm Tốt nghiệp 50/50 & Tổ hợp Đại học.',
        url: `${THPT_ORIGIN}${normalizedPath}`,
        imageUrl: `${url.origin}/og?type=home&brand=thpt`,
      });
    }
  }

  return context.next();
}
