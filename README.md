# Буквенный луг

Детская 3D-игра для браузера и Android. Выбери алфавит, перетащи букву на качели или в песочницу, собери слово или отправь другу открытку. В каждом из четырёх дворов есть семь площадок. Игра хранит двор на устройстве.

![Буквы на лугу](src/assets/interface/cover.webp)

## Запуск

Установи Node.js 22.12 или новее и выполни в корне проекта:

```sh
npm ci
npm run dev
```

Открой адрес из терминала. Для production-сборки выполни `npm run build`. Результат появится в `dist/`.

## Проверка и Android

```sh
npm test
npx playwright install chromium
npm run test:browser
```

Для Android нужны JDK 17 и Android SDK с платформой 34. Команда `npm run android:build` собирает отладочный APK в `android/app/build/outputs/apk/debug/`.

## Права

Оригинальный код игры распространяется по [лицензии MIT](LICENSE). Происхождение шаблона, графики, шрифтов и звука указано в [реестре материалов](licenses/SOURCES.md).
