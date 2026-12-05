// Smart Cut is an English-first preview. These locales translate the Picture check only (machine translation, not yet
// native-reviewed); every other key inherits English through this spread until reviewed translations are added.
import en from '../en/smart-cut.mjs';

export default {
  ...en,
  "app.smartCut.picture.eyebrow": "ПРОВЕРКА ИЗОБРАЖЕНИЯ · НА ЭТОМ УСТРОЙСТВЕ",
  "app.smartCut.picture.title": "Найти смену сцен и плохие фрагменты",
  "app.smartCut.picture.intro": "Просматривает ваши клипы кадр за кадром и ищет смену сцен, а также тёмные, размытые или застывшие фрагменты. Работает в браузере, ничего не загружает и не тратит кредиты.",
  "app.smartCut.picture.run": "Проверить изображение",
  "app.smartCut.picture.again": "Проверить снова",
  "app.smartCut.picture.stop": "Стоп",
  "app.smartCut.picture.running": "Проверка… {percent}%",
  "app.smartCut.picture.paused": "Приостановлено, пока эта вкладка в фоне. Вернитесь на эту вкладку, чтобы продолжить.",
  "app.smartCut.picture.unreadable": "Ваш браузер не может прочитать изображение этого клипа, поэтому здесь его нельзя проверить.",
  "app.smartCut.picture.shots": "Найдено смен сцен: {count}",
  "app.smartCut.picture.none": "Тёмных, размытых и застывших фрагментов не найдено.",
  "app.smartCut.picture.kind.dark": "Тёмный",
  "app.smartCut.picture.kind.blur": "Размытый",
  "app.smartCut.picture.kind.frozen": "Застывший",
  "app.smartCut.picture.split": "Также разделить клипы на смене сцен",
  "app.smartCut.picture.apply.one": "Вырезать фрагментов: {count}",
  "app.smartCut.picture.apply.other": "Вырезать фрагментов: {count}",
  "app.smartCut.picture.applySplit": "Разделить на смене сцен",
  "app.smartCut.picture.limits": "Останется больше 10 клипов или больше 60 секунд. Отключите часть вырезов и повторите попытку.",
};
