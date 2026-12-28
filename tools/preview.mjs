/* Makes img/preview.jpg, the picture people see when a link to the site is shared.
   Run again if the name or the look changes:  node tools/preview.mjs
   It shows no temperatures, because apps keep old copies for weeks. Needs Chrome. */
import { browser, serve } from './chrome.mjs';
const site = await serve(8125);
try {
  const b = await browser();
  const p = await b.page(1200, 630);
  await p.go(site.url + '#how'); // only for its fonts, colors, name and credits
  await p.until("typeof NAMES !== 'undefined' && M.length");
  await p.eval(`(async () => {
    const box = document.createElement('div');
    box.innerHTML = '<img src="img/winter-park-co.webp"><h1></h1><p>What will tomorrow feel like up there?</p><small></small>';
    box.querySelector('h1').textContent = NAMES.full;
    box.querySelector('small').textContent = MAP_CONFIG.credit;
    const style = document.createElement('style');
    style.textContent = \`body{margin:0}#preview{position:fixed;inset:0;overflow:hidden;color:#fff;background:#131838}
      #preview img{position:absolute;width:100%;height:100%;object-fit:cover}
      #preview::after{content:'';position:absolute;inset:0;background:linear-gradient(90deg,#131838f2 5%,#13183899 50%,#13183800 80%)}
      #preview :is(h1,p,small){position:absolute;z-index:1;margin:0;color:#fff}
      #preview h1{left:70px;top:190px;font-size:104px;font-weight:800;letter-spacing:-.04em;line-height:1}
      #preview p{left:74px;top:325px;width:520px;font-size:42px;font-weight:600;line-height:1.2;color:#ffc4b0}
      #preview small{right:16px;bottom:12px;font-size:16px}\`;
    box.id = 'preview';
    document.head.append(style);
    document.body.replaceChildren(box);
    await box.querySelector('img').decode();
    await document.fonts.ready;
  })()`);
  await new Promise(r => setTimeout(r, 500));
  await p.shot('img/preview.jpg', { format: 'jpeg', quality: 85 });
  await b.close();
} finally {
  site.stop();
}
process.exit(0);
