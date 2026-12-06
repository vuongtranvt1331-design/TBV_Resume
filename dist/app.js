// Play the original Swarm introduction on entry; stop it when a visitor changes sections.
let introCancelled = false;
function stopIntro() {
  if (window.__swarmRebuild?.app?.complete) return;
  introCancelled = true;
  window.__showPortfolio?.();
  if (window.__swarmRebuild) window.__swarmRebuild.stop(false);
}
function startIntro() {
  const script = document.createElement('script');
  script.src = 'swarm.js';
  script.onerror = () => window.__showPortfolio?.();
  script.onload = () => {
    if (introCancelled) { window.__swarmRebuild?.stop(false); return; }
  };
  document.body.appendChild(script);
  // Last-resort recovery if initialization or animation cannot finish.
  setTimeout(() => {
    if (!document.documentElement.classList.contains('swarm-pending')) return;
    window.__swarmRebuild?.stop(false);
    window.__showPortfolio?.();
  }, 60000);
}
const sectionLinks = [...document.querySelectorAll('.nav-section')];
const sections = sectionLinks.map(link => document.querySelector(link.getAttribute('href'))).filter(Boolean);
let activeSectionId = null;
let skipScrollUntil = 0;
let lastScrollInput = 0;
function markSection(id) {
  activeSectionId = id;
  sectionLinks.forEach(link => {
    const active = link.getAttribute('href') === `#${id}`;
    link.classList.toggle('is-active', active);
    if (active) link.setAttribute('aria-current', 'location');
    else link.removeAttribute('aria-current');
  });
}
function updateSection() {
  const marker = window.innerHeight * .32;
  let current = sections[0];
  for (const section of sections) if (section.getBoundingClientRect().top <= marker) current = section;
  if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) current = sections.at(-1);
  if (current) markSection(current.id);
}
document.querySelectorAll('a[href="#about"], a[href="#projects"], a[href="#experience"], a[href="#contact"]').forEach(link => link.addEventListener('click', event => {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const section = document.getElementById(link.hash.slice(1));
  if (!section) return;
  event.preventDefault();
  skipScrollUntil = performance.now() + 1200;
  if (section.id !== 'about' || activeSectionId !== section.id) stopIntro();
  markSection(section.id);
  if (location.hash !== link.hash) history.pushState(null, '', link.hash);
  section.scrollTo({top: 0, behavior: 'smooth'});
  const header = document.querySelector('.nav-shell');
  const headerHeight = header ? header.getBoundingClientRect().height : 0;
  window.scrollTo({top: section.getBoundingClientRect().top + window.scrollY - headerHeight, behavior: 'smooth'});
}));
for (const type of ['wheel', 'touchstart', 'keydown']) {
  window.addEventListener(type, () => { lastScrollInput = performance.now(); }, {passive:true});
}
window.addEventListener('scroll', () => {
  const now = performance.now();
  if (now >= skipScrollUntil && lastScrollInput && now - lastScrollInput < 1500) updateSection();
}, {passive:true});
window.addEventListener('resize', updateSection);
document.addEventListener('visibilitychange', () => { if (document.hidden) stopIntro(); });
updateSection();
startIntro();
const backdrop = document.getElementById('space-backdrop');
if (backdrop && window.SpaceBackdrop) {
  const context = backdrop.getContext('2d');
  const started = performance.now();
  function renderBackdrop(now) {
    if (document.visibilityState === 'visible') window.SpaceBackdrop.draw(context, (now - started) / 1000);
    requestAnimationFrame(renderBackdrop);
  }
  requestAnimationFrame(renderBackdrop);
}
