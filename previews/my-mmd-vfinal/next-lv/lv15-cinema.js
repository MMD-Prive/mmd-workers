'use strict';
// Editorial layer only. The existing in-memory booking/access handlers stay intact.
(() => {
  const previousHome = homePage;
  const previousMenu = menuPage;
  const previousContent = content;
  const previousBind = bind;
  const previousRender = render;
  const privateWorld = () => world === 'sigil';
  const homeView = () => privateWorld() ? 'sigil-home' : 'home';
  const scene = isPrivate => isPrivate ? 'cinema/sigil-underground-door.webp' : 'cinema/mmd-interior.webp';
  const people = ['HIEI', 'HIRO', 'HITO', 'HIMA'];
  const returnButton = (label, className = '') => `<button type="button" class="cinema-return ${className}" data-cinema-home>${icon('back')}<span>${label}</span></button>`;

  function teaser(isPrivate) {
    return `<section class="cinema-home-ending" aria-label="เกี่ยวกับ MY MMD">
      <button type="button" class="cinema-teaser" data-go="about">
        <img src="${scene(isPrivate)}" alt="${isPrivate ? 'ประตูวงกลมทางเข้า SĪGIL ใต้ดิน' : 'พื้นที่ภายในอาคาร MMD'}" loading="lazy">
        <span class="cinema-teaser-copy"><small>ABOUT / THE CLOSING SCENE</small><strong>เบื้องหลัง<br>ช่วงเวลาของคุณ</strong><span>เปิดเรื่องราว ${icon('arrow')}</span></span>
      </button>
      <p class="cinema-home-signature" lang="en">Discreet by desire,<br>Elegance by choice.</p>
    </section>`;
  }

  function about() {
    const isPrivate = privateWorld();
    const label = isPrivate ? 'MY SĪGIL' : 'MY MMD';
    const characterWorld = isPrivate ? 'sigil' : 'curated';
    return `<article class="cinema-story" aria-label="About ${label}">
      <header class="cinema-topbar">${returnButton('กลับ '+label)}<span>ABOUT / 01</span></header>
      <section class="cinema-poster">
        <img src="${scene(isPrivate)}" alt="${isPrivate ? 'ทางเข้า SĪGIL ชั้นใต้ดิน ผิวหินดำและประตูวงกลม' : 'อาคาร MMD เหนือพื้นดิน พื้นที่ทำงานท่ามกลางเมือง'}" fetchpriority="high">
        <div class="cinema-poster-top"><span>MMD PRIVÉ PRESENTS</span><span>${isPrivate ? 'THE PRIVATE EDIT' : 'THE CURATED EDIT'}</span></div>
        <div class="cinema-poster-copy"><p>BEHIND YOUR MOMENTS</p><h1>ทุกช่วงเวลา<br>มีเรื่องราว<br><em>อยู่เบื้องหลัง</em></h1><span>โลกของ MMD Privé และคนที่อยู่เคียงข้างคุณ</span></div>
        <a class="cinema-scroll" href="#cinema-world">เลื่อนดูเรื่องราว <span aria-hidden="true">↓</span></a>
      </section>

      <section class="cinema-chapter cinema-world" id="cinema-world">
        <p class="cinema-kicker">01 / THE WORLD</p>
        <h2 lang="en">MMD Privé.</h2>
        <p class="cinema-disciplines" lang="en">AGENCY <span>·</span> CASTING <span>·</span><br>PRODUCTION HOUSE</p>
        <p>จากพื้นที่ค้นหาคนที่ใช่<br>สู่การร่วมงานและเรื่องราวที่เกิดขึ้นจริง<br>MY MMD เชื่อมเรื่องเหล่านั้นไว้ในที่เดียว</p>
        <figure class="cinema-location"><img src="cinema/mmd-interior.webp" alt="ฉากอาคาร MMD เหนือพื้นดิน" loading="lazy"><figcaption>MMD PRIVÉ / ABOVE GROUND</figcaption></figure>
      </section>

      <section class="cinema-chapter cinema-people" id="cinema-people">
        <p class="cinema-kicker">02 / THE PEOPLE</p>
        <h2>เริ่มจากเปอร์<br>ดูแลต่อโดย <em lang="en">Kenji.</em></h2>
        <div class="cinema-person-pair${isPrivate ? ' is-solo' : ''}">
          ${isPrivate ? '' : '<figure><img src="assets/boss-per-welcome.webp" alt="เปอร์ · ผู้ก่อตั้ง MMD Privé" loading="lazy"><figcaption><strong>PER</strong><span>ผู้ก่อตั้ง MMD Privé</span></figcaption></figure>'}
          <figure><img src="${isPrivate ? 'booking-art/checking-access.webp' : 'assets/kenji-mmd-prive-suit-v2.webp'}" alt="Kenji · ผู้ช่วยดูแลสมาชิก" loading="lazy"><figcaption><strong>KENJI</strong><span>ผู้ช่วยดูแลสมาชิก</span></figcaption></figure>
        </div>
        <p>${isPrivate ? 'เปอร์ส่งต่อให้ Kenji ช่วยดูแลรายละเอียดและประสานคำขอ ส่วน Companion ที่คุณเลือกจะมาร่วมช่วงเวลาของคุณในวันงาน' : 'Kenji ช่วยดูแลรายละเอียดและคำขอของคุณ พร้อมพื้นที่ให้เลือกผู้ช่วยที่เข้ากับสไตล์ของคุณ'}</p>
        <div class="cinema-cast-title"><span>BY YOUR SIDE</span><span>04 / COMPANIONS</span></div>
        <div class="cinema-cast">${people.map((name, index) => `<figure><div class="cinema-cast-frame"><img src="lv15/${characterWorld}/${name.toLowerCase()}.webp" alt="${name} · ${isPrivate ? 'SĪGIL' : 'Curated'}" loading="lazy"><span>0${index + 1}</span></div><figcaption>${name}</figcaption></figure>`).join('')}</div>
        <p class="cinema-caption">ตัวละครผู้ช่วยใน MY MMD<br>ภาพในส่วนนี้แยกจากรายชื่อ Model ที่เปิดรับจอง</p>
      </section>

      ${isPrivate ? `<section class="cinema-hidden"><figure><img src="cinema/sigil-underground-door.webp" alt="ประตูวงกลม SĪGIL อยู่ชั้นใต้ดิน" loading="lazy"></figure><div><p class="cinema-kicker">03 / THE HIDDEN LAYER</p><h2>ลึกลงไป<br>ในโลกของ <em lang="en">SĪGIL.</em></h2><p>พื้นที่ส่วนตัวของเรื่องราว<br>และการดูแลที่อยู่ใกล้คุณขึ้น</p><p class="cinema-caption">ทางเข้าใต้ดิน · ประตูวงกลม SĪGIL</p></div></section>` : `<section class="cinema-curated-interlude"><p class="cinema-kicker">03 / YOUR OWN CHAPTER</p><h2>เลือกจากเซนส์ของคุณ<br>แล้วค่อย ๆ<br><em>รู้จักกันมากขึ้น</em></h2><p>ผู้ช่วยหลักหนึ่งคน เปลี่ยนได้<br>ประวัติและสิทธิ์ของคุณยังอยู่ครบ</p></section>`}

      <nav class="cinema-return-scene" aria-label="กลับหน้าหลัก">${returnButton('กลับไปยังพื้นที่ของคุณ', 'cinema-return-credits')}</nav>
      <div class="cinema-ending">
        <section class="cinema-credits" id="cinema-credits" aria-label="End credits">
          <p class="cinema-kicker">${isPrivate ? 'SĪGIL' : 'MMD PRIVÉ'} / THE CLOSING SCENE</p>
          <h2 lang="en">End Credits</h2>
          <ul class="cinema-creative-credits" lang="en">
            <li>ORIGINAL CONCEPT</li>
            <li>STORY &amp; WORLDBUILDING</li>
            <li>CHARACTER DESIGN</li>
            <li>ART DIRECTION</li>
            <li>VISUAL DEVELOPMENT</li>
            <li>CREATIVE DIRECTION</li>
          </ul>
        </section>
        <footer class="cinema-final" aria-label="Closing credits by Per">
          <span class="cinema-rule" aria-hidden="true"></span>
          <p class="cinema-slogan" lang="en">Discreet by desire,<br><em>Elegance by choice.</em></p>
          <p class="cinema-by-per" lang="en">By Per</p>
        </footer>
      </div>
    </article>`;
  }

  screenList.push(['about', 'curated', 'Curated · About / End Credits'], ['about', 'sigil', 'SĪGIL · About / End Credits']);
  homePage = privateMode => previousHome(privateMode) + teaser(privateMode);
  menuPage = () => previousMenu() + (world === 'model' ? '' : row('About / End Credits', 'เบื้องหลังช่วงเวลาของคุณ', 'about', 'book'));
  content = () => current === 'about' && world !== 'model' ? about() : previousContent();
  bind = function () {
    previousBind();
    app.querySelectorAll('[data-cinema-home]').forEach(button => {
      button.onclick = () => go(homeView(), world);
    });
  };
  render = function () {
    previousRender();
    app.classList.toggle('cinema-view', current === 'about' && world !== 'model');
    if (current === 'about' && world !== 'model') document.title = `${privateWorld() ? 'MY SĪGIL' : 'MY MMD'} · About / End Credits · Local Preview`;
  };
  render();
})();
