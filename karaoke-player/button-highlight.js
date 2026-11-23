// Shared click feedback for every button across HOMYAI PLAYER pages.
document.addEventListener('click', event => {
  const button = event.target.closest?.('button');
  if (!button || button.disabled) return;
  button.classList.remove('tap-highlight');
  void button.offsetWidth;
  button.classList.add('tap-highlight');
}, true);
document.addEventListener('animationend', event => {
  if (event.animationName === 'button-pulse') event.target.classList.remove('tap-highlight');
});
