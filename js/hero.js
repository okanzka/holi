/* Which of the header photos (background-image/hero-1…12.webp, see .hero.photo in style.css) this visit shows.
   Runs in the <head>, before the page is drawn, so only the chosen photo is downloaded.
   A new one on every opening or reload, never the same twice in a row; moving between pages keeps it. */
(function(){
  const COUNT = 12;
  const read = (s, k) => { try { return +window[s].getItem(k) || 0; } catch (e) { return 0; } };   // storage can be blocked
  const write = (s, k, v) => { try { window[s].setItem(k, v); } catch (e) {} };
  let shell = null;                                                        // Streamlit: the window around the pages lives as long as the visit
  try { if (parent !== window && parent.__go) shell = parent; } catch (e) {}
  const nav = performance.getEntriesByType('navigation')[0];
  let n = shell ? shell.__photo : nav && nav.type === 'reload' ? 0 : read('sessionStorage', 'heybe.photo');
  if (!(n >= 1 && n <= COUNT)) {
    const others = Array.from({ length: COUNT }, (_, i) => i + 1).filter(i => i !== read('localStorage', 'heybe.photo'));
    n = others[Math.floor(Math.random() * others.length)];
  }
  if (shell) shell.__photo = n;
  write('sessionStorage', 'heybe.photo', n); write('localStorage', 'heybe.photo', n);
  document.documentElement.dataset.photo = n;
})();
