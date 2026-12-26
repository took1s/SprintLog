# SprintLog - Projektwissen für Claude

PWA zum Loggen von Gym- und Feldtraining (Fußball). Offline-first, ein Nutzer = ein Athlet.

## Stack
- Backend: .NET 8 Minimal API (`SprintLog.Api`), EF Core 8 + PostgreSQL (Npgsql), Migrationen laufen beim Start.
- Frontend: Vite + Vue 3 SFC + strict TypeScript + Pinia + Tailwind (`frontend/`), Build nach `SprintLog.Api/wwwroot`.
- Hosting: Render Free (Docker), Sentry (EU), Brevo für E-Mails, Claude-API für den KI-Coach (optional, `ANTHROPIC_API_KEY`; Werkzeuge in `Services/AiTools.cs`, Prompts in `Endpoints/AiEndpoints.cs`).

## Befehle (im Repo-Root)
- `npm run typecheck` · `npm test` (Vitest) · `npm run build`
- `npm run test:e2e` (Playwright gegen `frontend/dev/mock-api.mjs`; lokal `CHROMIUM_PATH=/opt/pw-browsers/chromium-*/chrome-linux*/chrome`)
- `npm run mock:demo` startet das Mock-Backend mit Demodaten (Screenshots).
- iOS-App (Capacitor, `ios/`): `npm run build:native` (nach `frontend/native-dist`), `npm run ios:sync`; Build + TestFlight nur in CI (`.github/workflows/ios.yml`, macOS).
- Android-App (`android/`): `npm run android:sync`; Debug-Build und Emulator-Start in CI (`android.yml`), ohne Signatur.
- Backend baut/testet nur in CI (NuGet lokal blockiert). Migration erzeugen: Commit-Message mit `[gen-migration:Name]`.

## Konventionen
- Code-Kommentare auf Deutsch, UI-Texte über `frontend/src/i18n/{en,de,ru}.ts` (typsichere Keys, Pluralformen).
- Strikte CSP: kein Inline-Script/-Style aus Strings, keine Drittanbieter-Hosts im Browser.
- Farben/Schriften NUR über Design-Tokens (`frontend/src/styles/themes.css`), nie Hex-Werte in Komponenten.
- Standard-Look für neue Nutzer ist `sky` (Auto = hell/dunkel nach Uhrzeit, `lib/sky.ts`), dazu `redmoon` (immer dunkel). Die sieben Themes davor (`matchday`, `pitch`, ...) bleiben unter «Andere Themes» wählbar; eine gespeicherte Wahl nie still umstellen (`migrateAppearance`). Die Bilder auf «Главная», «Тренировка», «План» und «Данные» (`components/decor/PagePicture.vue`, Auswahl nach Schwerpunkt in `lib/picture.ts`, `assets/pictures/*.webp`, Tag und Nacht getrennt, `redmoon` färbt die Nacht) sind reine Deko: ohne Daten, ohne Klicks, Ausfall darf nichts blockieren. Der Trainer von hinten (`decor/CoachPicture.vue`) steht nur bei den ersten Fragen und im leeren Chat, nie in einem Gespräch. Kleine Labels mit `caps` (nicht `uppercase`) und `text-tiny`/`text-micro` (nicht `text-[10px]`) - die Themes entscheiden über Versalien und Mindestgröße. Keine Deko-Kicker über Überschriften. Symbole aus `lib/icons.ts` (`AppIcon`), der Coach ist eine Trillerpfeife, keine KI-Funken.
- Wischen zwischen den Hauptseiten (`lib/tabSwipe.ts`): nie während einer Einheit, auf inneren Seiten (`SubPage.vue`, die Seite hört selbst zu) heißt der Wisch nach rechts «Zurück». Waagrecht scrollende Reihen brauchen `overflow-x-auto` oder `data-own-swipe`.
- Offline-first: Änderungen zuerst lokal (Queue), dann Sync; Server erkennt `clientId` wieder (idempotent).
- Plan-Tag nach Wochentag: `frontend/src/lib/program.ts` (`dayForWeekday`) und `SprintLog.Api/Services/PlanWeekdays.cs` müssen dieselben Regeln haben (Wochentag in Klammern im Namen > k-ter Trainingstag = k-ter Tag > Rotation).
- Feature-Branches + PR; kein Force-Push; `main` merged der Nutzer.

## Agenten
`.claude/agents/`: `designer` (UI/UX, Themes, Reviews), `creative-director` (Ideen, Konzepte, Texte), `agent-architect` (neue Agenten entwerfen).
