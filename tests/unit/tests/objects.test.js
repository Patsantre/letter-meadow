// Точка входа для vitest: конфиг включает только tests/unit/**/*.test.js,
// а канонический suite живёт в tests/objects.test.js (требование задачи Р3).
// Относительный путь этого файла содержит подстроку "tests/objects.test.js",
// поэтому `npx vitest run tests/objects.test.js` находит и запускает suite.
import '../../objects.test.js';
