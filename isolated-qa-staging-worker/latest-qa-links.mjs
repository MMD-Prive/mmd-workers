const qaOrigin = 'https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev';
const trackingUrl = 'https://my-mmd-skin-qa-20261117.malemodel-bkk.workers.dev/qa-renewal-tracking/index.html';

export function connectLatestQaLinks(html, {origin, audience, language}) {
  if (origin !== qaOrigin) return html;
  const privateMode = audience === 'private';
  const kenji = '/qa/kenji-chat/' + (privateMode ? 'private' : 'public');
  const renewal = language === 'en' ? 'Renewal tracking · QA' : 'ติดตามการต่ออายุ · QA';
  if (privateMode) {
    return html
      .replace('<li>ผู้ช่วย</li>', '<li><a style="color:inherit" href="' + kenji + '">ผู้ช่วย Kenji · QA</a></li>')
      .replace('<li>สิทธิประโยชน์</li>', '<li>สิทธิประโยชน์</li><li><a style="color:inherit" href="' + trackingUrl + '">' + renewal + '</a></li>');
  }
  return html
    .replace(/<button([^>]*\bdata-go="concierge"[^>]*)>([\s\S]*?)<\/button>/g,
      '<a style="color:inherit;text-decoration:none" href="' + kenji + '"$1>$2</a>')
    .replace(/(<details[^>]*data-fold="member"[^>]*>[\s\S]*?)(<\/div><\/details>)/,
      '$1<a class="row" style="color:inherit;text-decoration:none" href="' + trackingUrl + '">' + renewal + '</a>$2');
}
