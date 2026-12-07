import { render } from 'preact';
import '@fontsource/roboto-condensed/400.css';
import '@fontsource/roboto-condensed/700.css';
import './ui/style.css';
import { Game } from './game/Game';
import { App } from './ui/App';

const game = new Game(document.getElementById('map') as HTMLCanvasElement, document.getElementById('labels') as HTMLCanvasElement);
render(<App game={game} />, document.getElementById('ui')!);
// шрифт нужен до первой отрисовки подписей
document.fonts.load('700 16px "Roboto Condensed"').finally(() => game.start());
// для отладки из консоли браузера
(window as unknown as { game: Game }).game = game;
