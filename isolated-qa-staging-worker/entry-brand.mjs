import {curatedLogo, privateLogo} from './locale-art.mjs';
import {poster} from './care-back-poster.mjs';

const entryStyles = `<style>
  .ad.ad-poster { width: 100%; padding-bottom: 16px; background: #100d0a }
  .ad-poster .ad-header { display:flex; align-items:center; justify-content:space-between; padding:8px 16px }
  .ad-poster .ad-header img { width:72px; height:48px; object-fit:contain }
  .ad-poster .ad-header img[data-sigil] { width:158px }
  .ad-poster .ad-header button { position:static; width:44px; height:44px; border:1px solid #b39763; border-radius:50%; color:#fff8ed; font-size:24px }
  .ad-poster .mmd-locale button { position:static }
  .ad-poster .ad-promotion { position:static; width:auto; height:auto; color:inherit; text-decoration:none }
  .ad-poster .ad-portrait { width:100%; height:auto; aspect-ratio:4/5 }
  .ad-poster .ad-copy { padding:16px 18px 0 }
  .ad-poster .ad-copy h1 { margin:0 0 12px; color:#fff8ed; font-size:clamp(24px,7vw,29px) }
  .ad-poster .ad-cta { display:block; padding:13px 12px; text-align:center; color:#18140f; background:#f3e7d2; border-radius:4px }
</style>`;

export function renderCareBackAd(html, isPrivate) {
  const logo = isPrivate ? privateLogo : curatedLogo;
  const brand = isPrivate ? 'SĪGIL 2027' : 'MMD Privé 2027';
  return html.replace(/<section class="ad" id="ad"[^>]*>[\s\S]*?<\/section>/, () =>
    `<section class="ad ad-poster" id="ad" data-mmd-label aria-label="โฆษณา 6 ปี Care Back">
      ${entryStyles}
      <div class="ad-header">
        <img src="${logo}" alt="${brand}"${isPrivate ? ' data-sigil' : ''}>
        <button type="button" aria-label="ปิดโฆษณา"><span aria-hidden="true">×</span></button>
      </div>
      <a class="ad-promotion" href="https://www.mmdbkk.com/promotion/6-years-care-back/">
        <img class="ad-portrait" src="${poster}" width="1200" height="1500" alt="">
        <div class="ad-copy">
          <h1 data-mmd-label>6 ปี Care Back</h1>
          <span class="ad-cta" data-mmd-label data-mmd-role="eyebrow">ดูโปรโมชัน</span>
        </div>
      </a>
    </section>`);
}
