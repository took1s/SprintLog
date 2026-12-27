import { createApp } from 'vue';
import { createPinia } from 'pinia';
import '@fontsource-variable/inter/wght.css';
// Theme-Schriften: Die CSS-Dateien sind klein, die Schriftdateien lädt der Browser erst, wenn ein Theme sie nutzt.
import '@fontsource-variable/oswald/wght.css';
import '@fontsource-variable/manrope/wght.css';
import '@fontsource/ibm-plex-sans/400.css';
import '@fontsource/ibm-plex-sans/700.css';
import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/600.css';
import './styles/app.css';
import { initAppearance } from './lib/theme';
import { initAppIcon } from './lib/appIcon';
import { ensureLocale, locale } from './i18n';
import App from './App.vue';
import { useAppStore } from './stores/app';
import { initMonitoring } from './lib/monitoring';
import { initEdgeBlur } from './lib/edgeBlur';
import { initScrollLock } from './lib/scrollLock';
import { initAndroidBack } from './lib/androidBack';

// Theme vor dem ersten Rendern setzen (kein Aufflackern).
initAppearance();
initEdgeBlur();
initScrollLock();
initAndroidBack();

const app = createApp(App);
const pinia = createPinia();
app.use(pinia);

// Texte der aktiven Sprache vor dem ersten Rendern laden (DE/RU sind eigene Chunks, Englisch ist immer da).
void ensureLocale(locale.value).catch(() => { /* offline ohne Cache: Englisch als Rückfall */ }).finally(() => {
  app.mount('#app');
  // Fehler-Monitoring erst nach dem ersten Rendern starten - verzögert den App-Start nicht.
  const store = useAppStore(pinia);
  void initMonitoring(app, () => store.user?.userId);
  // Saison-Symbol prüfen (Home-Bildschirm-Icon in der iOS-App, Favicon im Browser)
  initAppIcon();
});
