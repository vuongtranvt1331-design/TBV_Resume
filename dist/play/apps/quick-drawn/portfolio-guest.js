(() => {
  if (!new URLSearchParams(location.search).has('portfolio')) return;
  window.addEventListener('load', () => {
    const input = document.getElementById('username');
    if (input) input.value = '';
    const button = document.getElementById('openBotMenu');
    if (button) button.click();
  }, {once:true});
})();
