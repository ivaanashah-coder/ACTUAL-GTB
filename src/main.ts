import './ui/style.css';
import { Game } from './game';

new Game().start().catch((e) => {
  console.error(e);
  const m = document.getElementById('load-msg');
  if (m) m.innerHTML = `Something went wrong while loading: <b>${String(e?.message ?? e)}</b><br>Try reloading, or play <a href="./classic/">Ivaan's version</a>.`;
});
