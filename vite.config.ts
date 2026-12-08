import { defineConfig } from 'vite';
import preact from '@preact/preset-vite';
import { attachLan } from './server/lanServer';

// Номер сборки: новый при каждом запуске (и перезапуске) сервера. Клиент получает его через import.meta.env.VITE_BUILD,
// LAN-сервер — параметром: вкладка со старой версией игры не войдёт в лобби и перезагрузится сама.
const BUILD = String(Date.now());
process.env.VITE_BUILD = BUILD;

export default defineConfig({
  plugins: [
    preact(),
    {
      // LAN-сервер игры работает внутри dev-сервера: `npm run dev` на компьютере хоста
      name: 'world-of-war-lan',
      configureServer(server) { attachLan(server.httpServer as never, process.cwd(), BUILD); },
      configurePreviewServer(server) { attachLan(server.httpServer as never, process.cwd(), BUILD); },
      // номер сборки для онлайн-сервера (server/online.ts читает dist/build.txt)
      generateBundle() { this.emitFile({ type: 'asset', fileName: 'build.txt', source: BUILD }); },
    },
  ],
  server: { host: true, port: 5173 },
  preview: { host: true, port: 4173 },
  worker: { format: 'es' },
});
