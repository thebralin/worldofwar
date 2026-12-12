// World of War для ПК: окно с онлайн-версией игры (war.bralin.kz) — всегда последняя версия, одиночная и сетевая игра.
// Нет связи — страница www/offline.html с кнопкой «Повторить».
const { app, BrowserWindow, shell, Menu } = require('electron');
const path = require('path');

const URL = 'https://war.bralin.kz/';

function createWindow() {
  const win = new BrowserWindow({
    width: 1400, height: 880, minWidth: 900, minHeight: 600,
    backgroundColor: '#11151c', title: 'World of War',
    icon: path.join(__dirname, 'res', 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, sandbox: true },
  });
  Menu.setApplicationMenu(null);
  // ссылки наружу — в обычном браузере
  win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('did-fail-load', (_e, code, _desc, url, isMain) => {
    if (isMain && code !== -3) win.loadFile(path.join(__dirname, '..', 'www', 'offline.html'));
  });
  // F11 — на весь экран, F5 — обновить
  win.webContents.on('before-input-event', (e, input) => {
    if (input.type !== 'keyDown') return;
    if (input.key === 'F11') { win.setFullScreen(!win.isFullScreen()); e.preventDefault(); }
    if (input.key === 'F5') { win.loadURL(URL); e.preventDefault(); }
  });
  win.loadURL(URL);
}

app.whenReady().then(createWindow);
app.on('window-all-closed', () => app.quit());
