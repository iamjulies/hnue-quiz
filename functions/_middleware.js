export async function onRequest(context) {
  const url = new URL(context.request.url);
  if (url.hostname === 'hnue-quiz.pages.dev') {
    return Response.redirect(
      `https://hnue-quiz.iamjulies.id.vn${url.pathname}${url.search}`,
      301,
    );
  }
  return context.next();
}
