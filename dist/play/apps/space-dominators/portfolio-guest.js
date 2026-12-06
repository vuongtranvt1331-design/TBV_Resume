(() => {
  if (!new URLSearchParams(location.search).has('portfolio')) return;
  const start = () => {
    const button = document.getElementById('launch');
    if (button && !button.disabled) { button.click(); return; }
    setTimeout(start, 150);
  };
  window.addEventListener('load', start, {once:true});
})();
