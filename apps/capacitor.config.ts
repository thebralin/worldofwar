import type { CapacitorConfig } from '@capacitor/cli';
// World of War для Android: приложение открывает онлайн-версию (war.bralin.kz); www/ — запасная страница «нет связи»
const config: CapacitorConfig = {
  appId: 'kz.bralin.worldofwar',
  appName: 'World of War',
  webDir: 'www',
  backgroundColor: '#11151c',
  server: { url: 'https://war.bralin.kz', errorPath: 'offline.html' },
  android: { backgroundColor: '#11151c' },
};
export default config;
