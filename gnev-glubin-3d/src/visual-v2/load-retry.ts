import './load-retry.css';

export function offerRetry(id: string, message: string, retry: () => void) {
  const panel = document.createElement('div');
  panel.className = 'load-retry';
  panel.id = id;
  panel.setAttribute('role', 'alert');
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = 'Повторить';
  button.onclick = () => { panel.remove(); retry(); };
  panel.append(message, button);
  document.body.append(panel);
  button.focus({preventScroll: true});
  return panel;
}
