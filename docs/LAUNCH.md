# План запуска SprintLog

Составлен 25.12.2026. Цены и правила проверены в этот день по страницам из ссылок. Перед оплатой посмотри цену ещё раз.

Решения Illia: первая аудитория - футболисты-любители, которые ходят в зал. Дневник бесплатный, ИИ-тренер станет платным позже. iPhone и Android. Срок - к началу второй половины сезона.

## Коротко

- Цель: тест на друзьях и команде с 4 января, магазины в середине февраля.
- Ничего не покупать до конца первой недели теста, кроме аккаунтов разработчика.
- Реклама только после теста и только если люди возвращаются к приложению сами.
- Самое долгое - Google: новому личному аккаунту нужны 12 тестеров 14 дней подряд. Поэтому Android-тест начинаем первым.

## Даты

Единой даты начала второй половины сезона для любителей нет: её назначает твой союз или Kreis. Для примера, NOFV-Oberliga начинает [12-14 февраля 2027](https://nofv-online.de/files/Inhalt/Downloads/amtliche/2026/01.pdf) (в том же документе есть и 5-7 февраля). Проверь дату своей лиги и сдвинь план, если нужно.

| Когда | Что делаем | Готово, когда |
|---|---|---|
| 25.12 - 03.01 | Смержить готовые PR, проверить на своём iPhone. Заполнить имя и адрес в юридических страницах, отдать их юристу. Завести аккаунты Apple и Google | Приложение работает у тебя неделю без потери данных |
| 04.01 - 10.01 | Первые 3-5 человек, ты рядом и молчишь. iPhone через TestFlight, Android через закрытый тест | Каждый записал тренировку без подсказки |
| 11.01 - 31.01 | Закрытый тест на 15-20 человек, минимум 14 дней. Исправляем только то, что мешает | Выполнены условия из раздела «Тест» |
| до 01.02 | Объявить в Google Play, являешься ли ты trader | Статус отмечен в Play Console |
| 01.02 - 07.02 | Запрос доступа к публикации в Google, отправка в App Store | Обе заявки приняты на проверку |
| 08.02 - 21.02 | Запас на отказы и исправления, затем публикация | Приложение видно в обоих магазинах |
| с 22.02 | Маленькая реклама, если тест прошёл хорошо | См. раздел «Реклама» |

Если не успеваем, сдвигаем рекламу и магазины, но не тест.

## Бюджет

| Что | Цена | Обязательно? |
|---|---|---|
| [Apple Developer Program](https://developer.apple.com/programs/enroll/) | 99 долларов в год | Да, без него нет TestFlight и App Store |
| [Google Play Console](https://support.google.com/googleplay/android-developer/answer/6112435) | 25 долларов один раз | Да, для Google Play |
| [Render](https://render.com/pricing), сервер без засыпания | 7 долларов в месяц | С начала теста. Бесплатный засыпает через [15 минут](https://render.com/docs/free) и просыпается около минуты |
| [Claude API](https://platform.claude.com/docs/en/about-claude/pricing) | до 10 долларов в месяц, предел в PR 78 | Нет, но тогда тренер без ИИ. Минимальное пополнение 5 долларов |
| [Supabase](https://supabase.com/pricing), база | 0, позже от 25 долларов в месяц | Бесплатно до 500 МБ. Pro нужен, когда появятся чужие люди и важны копии от самого Supabase |
| Юрист | цену узнать | Советую: в приложении данные о здоровье |
| Реклама | до 100 евро | Нет |

Минимум на первые два месяца: 99 + 25 + 2 x 7 + 2 x 10 = 158 долларов без юриста, рекламы, налогов и обмена валюты. Если аккаунт Apple уже оплачен, около 59.

Отдельно поставь лимит расходов в самой Claude Console. Предел в приложении считает по ценам из кода, а лимит в консоли - последняя защита.

## Тест на 15-20 людях

Кого звать: 12-15 человек из своей и соседних команд, 2-3 человека, которые только ходят в зал, 1-2 новичка в зале. Для Google нужно не меньше 12 человек с Android, поэтому зови 16-18 с Android: кто выйдет из теста, того [перестают считать](https://support.google.com/googleplay/android-developer/answer/14151465). На iPhone хватит 5-8.

Если столько Android-пользователей нет, сначала выпускаем iPhone и веб-версию, а Google - когда наберём людей. Покупать тестеров не надо: Google смотрит, пользуются ли они приложением.

Что просим сделать:
1. Зарегистрироваться и записать первую тренировку. Не подсказывать, смотреть, где человек остановился.
2. Две недели записывать каждую тренировку.
3. Один раз записать подход без интернета и проверить, что он появился после.

Вопросы в конце каждой недели:
1. Что ты хотел сделать и не смог?
2. Пропадала ли запись?
3. Чем ты пользовался раньше и вернёшься ли туда?
4. Если бы SprintLog завтра исчез, было бы жаль? Почему?

Можно запускаться, если:
- ни одной потерянной тренировки за последние 14 дней;
- не меньше 8 из 10 записали первую тренировку без помощи;
- не меньше половины пользуются и на второй неделе;
- нет открытых ошибок, из-за которых нельзя закончить тренировку.

Числа - моя оценка для маленького теста, не стандарт.

## Что проверяют магазины

### Apple

- Первая сборка для внешних тестеров TestFlight проходит [проверку](https://developer.apple.com/help/app-store-connect/test-a-beta-version/invite-external-testers/), сборка живёт 90 дней.
- [Удаление аккаунта внутри приложения](https://developer.apple.com/help/app-review/guideline-reference/5-1-1-account-deletion/). Уже есть в настройках.
- [Правило 5.1.2](https://developer.apple.com/app-store/review/guidelines/): нужно ясно сказать, что данные уходят стороннему ИИ, и получить явное разрешение до отправки. Это делает PR с политикой и согласием.
- Проверяющему нужен готовый аккаунт с данными и включённый сервер. Пароль вписываешь ты в App Store Connect, не в репозиторий.
- Данные о здоровье нельзя использовать для рекламы. Значит, никаких рекламных трекеров в приложении.

### Google

- [12 тестеров 14 дней подряд](https://support.google.com/googleplay/android-developer/answer/14151465) для новых личных аккаунтов, потом заявка. Ответ обычно до 7 дней.
- [Анкета Health apps](https://support.google.com/googleplay/android-developer/answer/14738291): отметить тренировки, сон и питание.
- В описании должно быть сказано, что это [не медицинское изделие](https://support.google.com/googleplay/android-developer/answer/16679511). В текстах ниже это есть.
- [Data safety](https://support.google.com/googleplay/android-developer/answer/10144311) и ссылка на политику в приложении и в консоли.
- [Ссылка для удаления аккаунта](https://support.google.com/googleplay/android-developer/answer/13327111) из браузера, кроме кнопки в приложении.
- [Android 16 (API 36)](https://support.google.com/googleplay/android-developer/answer/11926878) как целевая версия.

### Твой адрес станет публичным?

Возможно, и это стоит решить до заявки. В ЕС магазины спрашивают, trader ли ты, то есть действуешь ли по бизнесу. У trader с личным аккаунтом [Google](https://support.google.com/googleplay/android-developer/answer/17594752) с 01.03.2027 показывает адрес и телефон. [Apple](https://developer.apple.com/help/app-store-connect/manage-compliance-information/manage-european-union-digital-services-act-trader-requirements/) для частных лиц показывает адрес или абонентский ящик, телефон и почту.

Бесплатное приложение как хобби - скорее не trader. Реклама приложения и будущая платная подписка говорят за trader. Google прямо пишет, что не решает это за тебя. Спроси юриста вместе с вопросом об Impressum.

## Тексты для магазинов (черновик)

Ограничения: название и подзаголовок Apple по 30 знаков, краткое описание Google 80. Все строки ниже проверены по длине.

### Русский

- Название: SprintLog: зал и футбол
- Подзаголовок (Apple): Дневник тренировок без сети
- Краткое описание (Google): Записывай зал и футбол в одном дневнике. Работает и без интернета.

Описание:

> Ты играешь в футбол и ходишь в зал? SprintLog видит обе нагрузки сразу.
>
> - Записывай подход в пару касаний, даже если в зале нет сети.
> - Планируй зал вокруг игры и командных тренировок.
> - Смотри, как растут веса и как ты восстанавливаешься.
> - Отмечай боль и рутины для восстановления.
> - Спроси ИИ-тренера, если хочешь. Без него дневник работает полностью.
>
> Без рекламы. Свои данные можно удалить в настройках.
>
> SprintLog не является медицинским изделием. Приложение не диагностирует, не лечит и не предотвращает болезни. При боли или травме обратись к врачу.

### Deutsch

- Name: SprintLog: Gym & Fußball
- Untertitel (Apple): Trainingstagebuch ohne Netz
- Kurzbeschreibung (Google): Gym und Fußball in einem Trainingstagebuch. Funktioniert auch ohne Netz.

Beschreibung:

> Du spielst Fußball und gehst ins Gym? SprintLog behält beide Belastungen im Blick.
>
> - Trag Sätze mit wenigen Tipps ein, auch ohne Netz im Studio.
> - Plane dein Krafttraining um Spiel und Teamtraining herum.
> - Sieh, wie deine Gewichte steigen und wie du dich erholst.
> - Halte Schmerzen und Reha-Routinen fest.
> - Frag den KI-Coach, wenn du willst. Das Tagebuch funktioniert auch ohne ihn.
>
> Ohne Werbung. Deine Daten kannst du in den Einstellungen löschen.
>
> SprintLog ist kein Medizinprodukt und dient nicht dazu, Krankheiten zu diagnostizieren, zu behandeln, zu heilen oder zu verhindern. Geh bei Schmerzen oder Verletzungen zum Arzt.

### English

- Name: SprintLog: Gym & Football
- Subtitle (Apple): Training log, works offline
- Short description (Google): Log gym and football training in one place. Works without internet.

Description:

> Play football and lift? SprintLog tracks both loads together.
>
> - Log a set in a few taps, even with no signal in the gym.
> - Plan your lifting around match day and team training.
> - See your lifts improve and how well you recover.
> - Track pain and rehab routines.
> - Ask the AI coach if you want to. The log works fully without it.
>
> No ads. You can delete your data in the settings.
>
> SprintLog is not a medical device and does not diagnose, treat, cure, or prevent any medical condition. See a healthcare professional about pain or injury.

Скриншоты, по порядку: запись подхода, главная с советом тренера, план недели с днём игры, прогресс, восстановление. На демо-данных, не на твоих.

## Реклама

Сначала бесплатно (с 08.02): чат своей команды, тренеры соседних команд, 2-3 коротких видео «день ног перед игрой: что убрать». Показывай настоящий экран, не обещай результат.

Платная реклама с 22.02, если выполнены условия теста:
1. [Apple Ads](https://ads.apple.com/app-store): новым аккаунтам обещают кредит 100 долларов, условия прочитай заранее. Люди там уже ищут дневник тренировок. Стоп через 14 дней или на 50 евро своих денег.
2. Instagram, Германия, 18-35, интерес к любительскому футболу: одно видео, 7 дней, не больше 50 евро. Минимальную сумму в день покажет Ads Manager: в открытых источниках она разная.

Решаем по одному числу: сколько стоит человек, который записал вторую тренировку. Не по показам и не по установкам. Если за 50 евро таких меньше 5, рекламу останавливаем и чиним приложение.

Лица до 18 лет: рекламу на них не направляем.

## Что делаешь только ты

- Аккаунты, оплата, пароли, подпись и публикация.
- Имя, адрес и почта в Impressum и политике.
- Решение trader или нет, разговор с юристом.
- Дата начала твоей лиги и список тестеров.
