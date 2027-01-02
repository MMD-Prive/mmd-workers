/* MMD Private Model Job Day — bilingual direct-first-job guide.
 * One canonical ACK remains behind the final explicit button. Language is never
 * placed inside the strict token-only LIFF return_to. Normal guide visits do not ACK.
 */
(() => {
  "use strict";
  const params = new URL(location.href).searchParams;
  const direct = params.get("source") === "direct_first_job";
  const token = String(params.get("t") || "").trim();
  const rulesVersion = String(params.get("rules_version") || "job-day-v2").trim();
  const rawReturn = String(params.get("return_to") || "").trim();
  const ACK = "https://mmdbkk.com/v1/model/direct-job-gate/ack";
  const LIFF = "https://miniapp.line.me/2010864854-N34SgCqq/";
  const normalize = value => /^en(?:-|$)/i.test(value || "") ? "en" : /^zh(?:-|$)/i.test(value || "") ? "zh" : "th";
  let saved = "";
  try { saved = window.localStorage?.getItem("mmd_sigil_lang") || ""; } catch (_) {}
  const locale = normalize(params.get("lang") || saved || document.documentElement?.lang || "th");
  const en = locale !== "th"; // Chinese job confirmation can read the English guide fallback, then returns to zh.
  const root = document.getElementById("mmd-jobday-v2");
  if (!root) return;
  const englishCopy = Object.freeze({
  "พี่ครับ": "Hi there,",
  "วันงานไม่ต้องจำทุกอย่างเองนะครับ ต้าเรียงไว้ให้เป็นจังหวะแล้ว — เช็กตัวเองก่อนออก เปิด MY MODEL ไว้เป็นจุดอ้างอิง และถ้ามีอะไรเปลี่ยน บอก MMD ตรง ๆ ได้เลย เราจะได้ช่วยกันแก้ทัน": "You don’t need to remember everything on job day. I’ve broken it into simple steps: check yourself before leaving, keep MY MODEL open as your reference, and tell MMD honestly if anything changes so we can help in time.",
  "อ่านขั้นตอน": "Read the steps",
  "จำแค่ 4 จังหวะก็พอครับ": "Just remember these four moments",
  "เช็กตัวเอง → เดินทางและสื่อสาร → ถึงแล้วบอก → รอสัญญาณก่อนเริ่ม ที่เหลือเปิดดูทีละส่วนเมื่อจำเป็น": "Check yourself → travel and communicate → tell us when you arrive → wait for the go-ahead. Open the other sections as needed.",
  "มีอะไรเปลี่ยน บอกเร็วและบอกตามจริง": "If anything changes, tell us early and honestly",
  "MMD จะได้ช่วยพี่จัดเวลา ประสานลูกค้า หรือหาทางออกก่อนที่เรื่องเล็กจะกลายเป็นเรื่องใหญ่ครับ": "MMD can help you manage the timing, coordinate with the client, or find a solution before a small problem becomes a big one.",
  "เช็กตัวเองก่อนออก": "Check yourself before leaving",
  "ไม่ใช่เช็กลิสต์จับผิดครับ แค่ดูว่าร่างกาย โทรศัพท์ เวลา และการเดินทางพร้อมพอให้ไปถึงงานแบบไม่รีบเกินไป": "This isn’t a checklist to catch mistakes. It’s a quick check that your health, phone, timing and travel plans are ready, so you can arrive without rushing.",
  "ร่างกายโอเค ไม่ฝืนตัวเอง": "Feeling well; not pushing myself",
  "โทรศัพท์ / เน็ตพร้อม": "Phone and internet ready",
  "เปิดแจ้งเตือน LINE": "LINE notifications on",
  "ชุดตรงบรีฟ": "Outfit matches the brief",
  "เช็กเวลาและสถานที่": "Time and location checked",
  "เปิด MY MODEL ได้": "Can open MY MODEL",
  "ค่อย ๆ ไปทีละจังหวะ": "Take it one step at a time",
  "แต่ละขั้นมีไว้ช่วยลดความสับสน ไม่ได้มีไว้จับผิดครับ ถ้ามีอะไรเปลี่ยน แค่บอกเร็วและบอกตามจริง เราจะช่วยกันจัดการง่ายกว่า": "Each step reduces confusion, not to catch you out. If anything changes, tell us early and honestly; it makes it easier for us to solve together.",
  "ก่อนออก — เช็กตัวเองก่อน": "Before leaving — check yourself",
  "ถ้าก่อนวันงานเริ่มไม่สบาย เพลีย หรือดูแล้วไม่น่าฝืน รีบแจ้งตั้งแต่เริ่มรู้สึกนะครับ ประเมินตัวเองตรง ๆ ถ้าไม่ไหวอย่าฝืน เรารับผิดชอบทั้งต่อตัวเอง ลูกค้า และคนรอบข้าง": "If you start feeling ill, tired, or unfit before the job, tell us as soon as you notice. Assess yourself honestly; don’t force yourself if you are not well. We are responsible to ourselves, our client, and the people around us.",
  "ดูบรีฟ เวลา สถานที่ และชุดให้ครบ": "Review the brief, time, location and outfit",
  "ร่างกายไม่โอเค แจ้งทันทีที่รู้สึก": "Let us know as soon as you feel unwell",
  "เผื่อเวลาเดินทางให้พอ": "Allow enough travel time",
  "ถ้ามีอะไรไม่ตรงกับบรีฟ บอก MMD ก่อนออก": "If something doesn’t match the brief, tell MMD before leaving",
  "ระหว่างทาง — มีอะไรบอกตรง ๆ": "On the way — tell us honestly",
  "ตื่นสาย รถมีปัญหา ฝนตก หรือมีเหตุจำเป็นกะทันหันเกิดขึ้นได้ครับ สิ่งสำคัญคืออย่าหนีหายหรือแต่งเรื่อง บอกตามตรงเร็วที่สุด แล้ว MMD จะช่วยคุยกับลูกค้าให้ว่าจะรอ ปรับเวลา หรือนัดใหม่": "Oversleeping, car trouble, rain or sudden emergencies can happen. The important thing is not to disappear or invent a story. Tell us the truth as soon as possible, and MMD can help speak to the client about waiting, adjusting the time, or rescheduling.",
  "แจ้งทันทีที่รู้ว่า ETA เปลี่ยน": "Tell us as soon as your ETA changes",
  "บอกเหตุผลตามจริงได้เลย": "Be honest about the reason",
  "ส่ง location หรือเวลาโดยประมาณเมื่อจำเป็น": "Share your location or estimated time when needed",
  "อย่าปล่อยให้ทุกคนเดา เพราะยิ่งช้า ยิ่งแก้ยาก": "Don’t leave everyone guessing; delays make problems harder to solve",
  "ถึงพื้นที่ — ให้ทุกคนรู้ว่าพี่อยู่ตรงไหน": "On arrival — let us know where you are",
  "ถึงแล้วแจ้งสั้น ๆ ก็พอครับ เหตุผลคือ MMD จะได้รู้ว่าพี่ปลอดภัยและพร้อม ส่วนถ้าจุดนัดเปลี่ยนหรือยังไม่แน่ใจ รอให้ข้อมูลตรงกันก่อนค่อยเข้าไป": "A short update when you arrive is enough. It helps MMD know you are safe and ready. If the meeting point changes or you are unsure, wait until the details agree before going in.",
  "แจ้งว่า “ถึงแล้ว”": "Send an “Arrived” update",
  "เช็กจุดนัดกับบรีฟอีกครั้ง": "Check the meeting point against the brief again",
  "พบลูกค้าแล้ว แจ้งสั้น ๆ ให้ MMD รู้": "When you meet the client, send MMD a quick update",
  "ถ้าสถานที่หรือเงื่อนไขไม่ตรง อย่าเพิ่งฝืนไปต่อ": "If the location or terms differ, don’t force yourself to continue",
  "ก่อนเริ่ม — รอสัญญาณให้ตรงกัน": "Before starting — wait for the same go-ahead",
  "บางงานยังมีเรื่องยอดคงเหลือหรือการยืนยันหน้างานอยู่ครับ การรอสัญญาณจาก MMD ไม่ได้ทำให้ช้า แต่ช่วยกันไม่ให้พี่กับลูกค้าเข้าใจคนละเรื่องแล้วต้องมาแก้ทีหลัง": "Some jobs still have an outstanding balance or on-site confirmation. Waiting for MMD’s signal helps prevent you and the client from having different expectations that need fixing later.",
  "สลิปจากลูกค้าเป็นหลักฐาน แต่ MMD ยังต้องเช็กยอด": "A client’s transfer slip is evidence, but MMD still needs to verify the payment",
  "ถ้ามียอดค้าง ให้รอคำยืนยันก่อน": "If a balance is outstanding, wait for confirmation first",
  "ถ้าลูกค้าถามเรื่องเงิน ส่งให้ MMD ช่วยตอบได้": "If the client asks about money, let MMD help answer",
  "เริ่มเมื่อทุกฝ่ายเห็นสถานะตรงกัน": "Start when everyone has the same confirmed status",
  "ระหว่างงาน — ใช้บรีฟเป็นเข็มทิศ": "During the job — use the brief as your guide",
  "พี่ไม่ต้องแข็งตามข้อความทุกคำครับ แต่ขอให้ยึดขอบเขตและสิ่งที่ตกลงกันไว้ ถ้ามีอะไรเปลี่ยนหรือทำให้ไม่สบายใจ บอก MMD ได้ทันที เราจะช่วยดูทางออกให้": "You don’t need to follow every word rigidly, but keep within the agreed scope and boundaries. If anything changes or makes you uncomfortable, tell MMD right away; we’ll help find a solution.",
  "เรื่องเงินหรือเงื่อนไขใหม่ ให้ MMD ช่วยคุย": "Let MMD discuss any new payment or terms",
  "ไม่รับดีลที่ทำให้ขอบเขตงานคลุมเครือ": "Don’t accept arrangements that make the agreed scope unclear",
  "รักษาข้อมูลส่วนตัวของลูกค้า": "Protect the client’s personal information",
  "รู้สึกไม่ปลอดภัยหรือผิดปกติ แจ้งได้ทันที": "If you feel unsafe or something seems wrong, tell us immediately",
  "จบงาน — บอกให้รู้ว่าพี่โอเค": "After the job — let us know you’re okay",
  "หลังงานจบ แจ้ง MMD สั้น ๆ ว่าจบแล้ว และบอกอีกครั้งเมื่อแยกจากลูกค้า เหตุผลหลักคือให้เรารู้ว่าพี่ออกจากพื้นที่เรียบร้อยและปิดงานได้ถูกต้องครับ": "When the job ends, send MMD a short update. Tell us again after you have separated from the client. This helps us know you have left safely and can close the job correctly.",
  "แจ้งว่า “จบงานแล้ว”": "Send a “Job finished” update",
  "แยกจากลูกค้าแล้ว แจ้งอีกครั้ง": "Update us again after separating from the client",
  "ถ้ามีทิปส์หรือค่าใช้จ่ายเพิ่ม บอกตามจริง": "Report any tips or additional expenses honestly",
  "มีอะไรค้างใจ เล่าไว้ได้เลย ไม่ต้องเก็บไปคิดคนเดียว": "If something is on your mind, tell us; you don’t need to handle it alone",
  "เปิด MY MODEL ไว้เป็นจุดอ้างอิงเดียวกัน": "Keep MY MODEL as your shared reference",
  "เวลา บรีฟ จุดนัด และสถานะงานอยู่ตรงนี้ ถ้าจังหวะไหนไม่แน่ใจ ให้กลับมาดูตรงนี้ก่อน จะช่วยให้พี่กับ MMD เห็นข้อมูลชุดเดียวกันครับ": "The timing, brief, meeting point and job status are all here. If you are unsure at any point, check MY MODEL first so you and MMD see the same information.",
  "ก่อนเริ่ม": "Before starting",
  "ถ้ายังมีสถานะหรือยอดที่ต้องยืนยัน ให้รอสัญญาณจาก MMD ก่อน เพื่อไม่ให้ต้องย้อนมาแก้ทีหลัง": "If a status or amount still needs verification, wait for MMD’s confirmation so we don’t need to correct things later.",
  "เรื่องที่ต้องขอความร่วมมือจากใจ": "A few things we ask from the heart",
  "ตรงนี้ต้าไม่ได้อยากออกกฎใส่พี่ แค่อยากอธิบายว่าทำไมบางเรื่องต้องรีบบอก เพราะยิ่งรู้เร็ว เรายิ่งช่วยกันแก้ได้ดีครับ": "I’m not here to lay down rules. I want to explain why it helps to tell us about certain things early: the sooner we know, the sooner we can help.",
  "ถ้าร่างกายไม่ไหว": "If you are not feeling well",
  "ถ้าก่อนวันงานเริ่มไม่สบายหรือรู้สึกว่าฝืนแล้วไม่น่าดี แจ้งทันทีที่เริ่มรู้สึกครับ ถ้าไม่ไหวอย่าฝืน สุขภาพพี่มาก่อน และเราก็มีหน้าที่รับผิดชอบต่อลูกค้าและคนรอบข้างด้วย": "If you start feeling unwell or that it would be unwise to push yourself before the job, tell us as soon as you notice. Don’t force yourself. Your health comes first, and we also have responsibilities to clients and those around us.",
  "ถ้าตื่นสาย / มีเหตุกะทันหัน": "If you oversleep or have a sudden emergency",
  "เรื่องแบบนี้เกิดขึ้นได้ครับ บอกตรง ๆ ได้เลย ถ้าเรารู้ความจริงเร็ว MMD ยังช่วยคุยให้ลูกค้ารอ ปรับเวลา หรือนัดใหม่ได้โดยไม่ต้องจบด้วยอารมณ์เสีย": "These things can happen. Please tell us honestly. If we know early, MMD can still help the client wait, adjust the timing, or reschedule without unnecessary frustration.",
  "ถ้าหายไปเลยล่ะ… อาเมน": "If you simply disappear… oh dear",
  "อันนี้ต้าไม่อยากให้เกิดจริง ๆ ครับ เพราะพอไม่มีข้อมูลให้ช่วยแก้ เรื่องเล็กจะกลายเป็นเรื่องใหญ่ทันที ทั้งยอดที่ลูกค้าชำระไปและค่าใช้จ่ายจริงที่ MMD ต้องรับผิดชอบอาจกลายเป็นความเสียหายที่พี่ต้องรับผิดชอบตามหลักฐาน อย่าให้ไปถึงจุดนั้นเลย บอกกันตรง ๆ ก่อน ยังช่วยกันได้เสมอ": "I really don’t want this to happen. Without information, a small issue can become a serious loss. Payments already made by the client and actual costs MMD has incurred may become documented losses for which you could be responsible. Let’s avoid that; communicate honestly first, and we can still help.",
  "เรื่องข้อมูลส่วนตัว": "About personal information",
  "ลูกค้าไว้ใจให้ MMD ดูแลชื่อ สถานที่ ห้องพัก แชต และรายละเอียดส่วนตัว ขอให้พี่ช่วยเก็บไว้ในบริบทของงานเท่านั้นครับ เพราะความไว้ใจแบบนี้เสียแล้วสร้างกลับยากมาก": "Clients trust MMD with their names, locations, room details, chats and personal information. Please keep this information within the job context only. Trust like this is difficult to rebuild once lost.",
  "เตรียมแค่นี้ก็อุ่นใจขึ้นเยอะ": "These basics help you feel prepared",
  "โทรศัพท์แบตเต็ม": "Fully charged phone",
  "Power bank / สายชาร์จ": "Power bank / charging cable",
  "เน็ตพร้อมใช้": "Internet connection ready",
  "ของใช้ส่วนตัว": "Personal essentials",
  "เงินสดสำรองเล็กน้อย": "A little emergency cash",
  "ยาประจำตัวถ้ามี": "Regular medication if needed",
  "โอเคครับ พร้อมแล้ว ค่อย ๆ ไปทีละขั้น": "Okay, when you’re ready, take it a step at a time",
  "เปิด MY MODEL ไว้เป็นหลัก แล้วไปตามจังหวะของงาน ถ้ามีอะไรไม่แน่ใจ เปลี่ยนแผน หรือรู้สึกไม่โอเค บอก MMD ได้ทันที ไม่ต้องรอให้เรื่องใหญ่ก่อน": "Keep MY MODEL as your reference and follow the job’s steps. If you are unsure, plans change, or something doesn’t feel right, tell MMD immediately. You don’t have to wait for a small issue to become a big one.",
  "ต้องการความช่วยเหลือ หรืออยากอ่านเพิ่ม": "Need help or want to read more?",
  "ถ้าอันตรายอยู่ตรงหน้า โทร 191 ก่อน แล้วค่อยแจ้ง MMD ครับ": "If you are in immediate danger, call 191 first, then inform MMD.",
  "สำหรับ Model": "For models",
  "ขอบเขตและความยินยอม": "Boundaries and consent",
  "แจ้งเรื่องหลังงาน": "Report a concern after the job",
  "กติกา Private Model": "Private Model guidelines",
  "แจ้ง MMD ทาง LINE": "Contact MMD on LINE",
  "กลับไปอ่านเรื่องขอบเขต": "Read boundaries and consent",
  "อ่านจบแล้ว · กลับ MY MODEL": "Finished reading · Return to MY MODEL",
  "อ่าน Job Day Guide จบแล้ว และกลับไป MY MODEL": "Finished reading the Job Day Guide and return to MY MODEL",
  "ไปต่อ": "Continue"
});
  function translatedText(node) {
    const raw = String(node.nodeValue || "");
    const value = englishCopy[raw.trim()];
    if (value) node.nodeValue = raw.replace(raw.trim(), value);
  }
  function translateGuide() {
    if (!en || typeof document.createTreeWalker !== "function") return;
    document.documentElement.lang = "en";
    for (const area of [root, document.getElementById("mmdNext")].filter(Boolean)) {
      const walker = document.createTreeWalker(area, 4);
      let n;
      while ((n = walker.nextNode())) {
        if (n.parentElement?.closest("script,style")) continue;
        translatedText(n);
      }
      for (const el of area.querySelectorAll("[aria-label]")) {
        const v = englishCopy[el.getAttribute("aria-label")];
        if (v) el.setAttribute("aria-label", v);
      }
    }
    root.querySelectorAll("[data-tart-greeting]").forEach(n => { n.textContent = "Hi there,"; });
  }
  function switcher() {
    if (!document.createElement || !root.querySelectorAll || root.querySelector("[data-mmd-guide-language]")) return;
    const row = document.createElement("div");
    row.setAttribute("data-mmd-guide-language", "1");
    row.setAttribute("aria-label","Guide language");
    row.style.cssText = "display:flex;justify-content:flex-end;gap:8px;flex-wrap:wrap;padding:4px 14px 12px";
    for (const [code,label] of [["th","ไทย"],["en","English"]]) {
      const b = document.createElement("button");
      b.type = "button"; b.textContent = label;
      b.setAttribute("aria-pressed", (code === "en") === en ? "true" : "false");
      b.style.cssText = "min-height:44px;padding:0 14px;border-radius:999px;border:1px solid #cbb996;background:" + (((code==="en")===en) ? "#cbb996;color:#161513" : "#11100f;color:#fff8ed");
      b.addEventListener("click", () => {
        const u = new URL(location.href);
        u.searchParams.set("lang", code);
        // Same page + existing token; no external navigation or ACK on a language change.
        location.replace(u.pathname + u.search + u.hash);
      });
      row.appendChild(b);
    }
    if(locale==="zh"){
      const p=document.createElement("p");p.textContent="This guide is available in Thai and English. The job confirmation will return to Chinese.";p.style.cssText="font-size:13px;line-height:1.5;max-width:100%;color:#fff8ed";row.appendChild(p);
    }
    const header=root.querySelector(".mjd2-top");
    if(header?.insertAdjacentElement)header.insertAdjacentElement("afterend",row);
  }
  function setLink(selector, href, caption) {
    const el = root.querySelector(selector);
    if(!el||!el.setAttribute) return;
    el.setAttribute("href",href);el.textContent=caption;el.setAttribute("aria-label",caption);
  }
  function guideNavigation(){
    if(!root.querySelectorAll) return;
    if(direct){
      // The previous Open MY MODEL actions left the signed first-job flow.
      // Keep all non-final primary actions on this guide; only the final CTA can ACK.
      const final = root.querySelector(".mjd2-final");
      if(final) final.id="first-job-guide-ack";
      setLink(".mjd2-hero .mjd2-btn-primary","#job-flow",en?"Read the first-job guide":"อ่านคู่มือก่อนรับงาน");
      setLink(".mjd2-hero .mjd2-btn-ghost","#quick-check",en?"Quick checklist":"เช็กความพร้อม");
      setLink(".mjd2-hub .mjd2-btn-primary","#first-job-guide-ack",en?"Continue to acknowledgement":"ไปยังขั้นรับทราบคู่มือ");
      setLink(".mjd2-sticky a:first-child","#job-flow",en?"Read guide":"อ่านคู่มือ");
      setLink(".mjd2-sticky a:last-child","#first-job-guide-ack",en?"Go to acknowledgement":"ขั้นรับทราบ");
      setLink(".mjd2-final .mjd2-btn-ghost","#job-flow",en?"Read again":"อ่านอีกครั้ง");
    } else {
      // Preserve existing model-hub completion parameters and normal guide behaviour.
      for (const link of root.querySelectorAll('a[href*="miniapp.line.me/"]')) {
        const u = new URL(link.href,location.href);
        if(u.origin==="https://miniapp.line.me" && /^\/201086(?:2595-yT4DCEMc|4854-N34SgCqq)\/?$/.test(u.pathname)){
          u.pathname="/2010864854-N34SgCqq/";
          u.searchParams.set("lang",locale);
          link.href=u.toString();
        }
      }
    }
  }
  translateGuide();switcher();guideNavigation();
  // Existing care-links embed moves its section at the next tick. Reapply once
  // after that move without a perpetual observer or changing the ACK result.
  if (root.querySelectorAll && typeof setTimeout==="function") setTimeout(()=>{translateGuide();guideNavigation();},80);
  if (params.get("source") !== "direct_first_job") return;
  function safeReturnTo(value) {
    if (!value.startsWith("/") || value.startsWith("//") || value.includes("\\")) return "";
    let u;
    try { u = new URL(value, "https://mmdbkk.com"); } catch { return ""; }
    if (u.origin !== "https://mmdbkk.com" || u.pathname !== "/sigil/confirm/job-model") return "";
    const keys = [...u.searchParams.keys()];
    if (keys.length !== 1 || keys[0] !== "t" || u.searchParams.get("t") !== token) return "";
    return u.pathname + "?t=" + encodeURIComponent(token);
  }
  const returnTo = safeReturnTo(rawReturn) || (token ? "/sigil/confirm/job-model?t=" + encodeURIComponent(token) : "");
  const button = root?.querySelector(".mjd2-final .mjd2-btn-primary");
  if (!button || !token || !returnTo) return;
  const acknowledge = en ? "I’ve read and understood the guide" : "ฉันอ่านและเข้าใจแล้ว";
  let status = root.querySelector("[data-direct-first-job-ack-state]");
  if (!status) {
    status = document.createElement("p");
    status.setAttribute("data-direct-first-job-ack-state", "1");
    status.style.margin = "10px 0 0";
    status.style.fontSize = "12px";
    status.style.lineHeight = "1.55";
    status.style.color = "#aaa29a";
    button.insertAdjacentElement("afterend", status);
  }
  button.href = "#first-job-guide-ack";
  button.textContent = acknowledge;
  button.setAttribute("aria-label", acknowledge);
  button.removeAttribute?.("data-job-day-guide-complete");
  button.setAttribute("data-direct-first-job-ack", "1");
  if(status.setAttribute) status.setAttribute("aria-live","polite");
  status.textContent = en ? "This acknowledges the guide only. Return to job details to accept the job separately." : "รับทราบคู่มือเท่านั้น จากนั้นกลับไปรับงานแยกอีกครั้ง";
  function reenterLine() {
    const u = new URL(LIFF);
    u.searchParams.set("handoff", "job-confirmed");
    u.searchParams.set("return_to", returnTo); // exactly one token query key
    u.searchParams.set("lang", locale);
    location.replace(u.toString());
  }
  button.addEventListener("click", async (event) => {
    event.preventDefault();
    if (button.dataset.busy === "1") return;
    button.dataset.busy = "1";
    button.textContent = en ? "Saving…" : "กำลังบันทึก…";
    status.textContent = "";
    try {
      const response = await fetch(ACK, {
        method: "POST", credentials: "include", cache: "no-store",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ t: token, completed: true, rules_version: rulesVersion }),
      });
      const body = await response.json().catch(() => ({}));
      if (response.status === 401 && /^model_session_(required|invalid|expired)$/.test(String(body.error || ""))) {
        reenterLine();
        return;
      }
      if (!response.ok || body.ok !== true || body.required === true) throw new Error(body.error || "ack_failed");
      button.textContent = en ? "Open job details" : "เปิดรายละเอียดงาน";
      status.textContent = en ? "Saved. Returning to your job…" : "รับทราบแล้ว · กำลังกลับไปที่งาน";
      // The local browser return may carry the locale; the LIFF return_to above may not.
      setTimeout(() => location.replace(returnTo + "&lang=" + encodeURIComponent(locale)), 220);
    } catch {
      button.dataset.busy = "0";
      button.textContent = acknowledge;
      status.textContent = en ? "Couldn’t save your acknowledgement. Please try again." : "ยังบันทึกรับทราบไม่ได้ กรุณาลองอีกครั้ง";
    }
  });
})();
