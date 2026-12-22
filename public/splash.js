// The startup logo, on the web page and the TV page. It loads before anything else, so the logo is there straight away.
//
// Opening SignalBox draws the logo once (splash.svg, 2.6 s). The page is often ready long before that, so the logo is
// always allowed to finish drawing first. If the page still isn't ready a second later, the wave starts rolling (that's in
// splash.svg too), so a slow connection doesn't look frozen.
// Reloading in the same tab skips the drawing: the rolling logo (loading.svg) goes away the moment the page is ready.
(() => {
  const el = document.getElementById('splash');
  const DRAWN = 2700; // the drawing, plus a moment for its first frame
  let again = matchMedia('(prefers-reduced-motion: reduce)').matches;
  try { again = again || sessionStorage.getItem('sb.drawn') === '1'; sessionStorage.setItem('sb.drawn', '1'); } catch (err) { /* private mode */ }
  let ready = false;
  let drawn = again;
  const leave = () => {
    if (!ready || !drawn || el.className === 'out') return;
    el.className = 'out';
    setTimeout(() => el.remove(), 300);
  };
  /** Resolves when the drawing is done. Building a page makes it stutter, so the apps fetch what they need, then wait for this. */
  let tell;
  window.sbDrawn = new Promise((resolve) => { tell = resolve; });
  const done = () => { drawn = true; tell(); leave(); };
  if (again) tell();
  const img = el.querySelector('img');
  if (!again) { img.onload = () => setTimeout(done, DRAWN); img.onerror = done; }
  img.src = again ? '/loading.svg' : '/splash.svg';
  /** The page has something to show */
  window.sbReady = () => { ready = true; leave(); };
  setTimeout(() => { ready = true; done(); }, 20000); // whatever happens, never in the way for good
})();
