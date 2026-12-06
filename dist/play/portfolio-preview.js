(() => {
 if (!new URLSearchParams(location.search).has('portfolioPreview')) return;
 let attempts = 0;
 const demonstrate = () => {
   const empty = document.getElementById('card-empty-state');
   const card = document.getElementById('practice-card');
   const word = document.getElementById('fc-front-word');
   if (!empty || !card || !word) return;
   if (getComputedStyle(empty).display === 'none') return;
   empty.classList.add('hidden');
   empty.hidden = true;
   card.classList.remove('hidden');
   card.hidden = false;
   word.textContent = 'curiosity';
   document.getElementById('fc-front-context').textContent = 'Curiosity makes learning an adventure.';
   document.getElementById('card-num-front').textContent = '1 / 1';
   const controls = document.getElementById('retrieval-controls');
   if (controls) { controls.classList.remove('hidden'); controls.hidden = false; }
 };
 const go = () => {
   const button = document.getElementById('btn-continue-guest');
   const modal = document.getElementById('modal-login');
   if (button && !button.disabled && modal && getComputedStyle(modal).display !== 'none') {
     button.click(); setTimeout(demonstrate, 1000); return;
   }
   if (attempts === 12) demonstrate();
   if (++attempts < 80) setTimeout(go, 250);
   else demonstrate();
 };
 window.addEventListener('load', go, {once:true});
})();
