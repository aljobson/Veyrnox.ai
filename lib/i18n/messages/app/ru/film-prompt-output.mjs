// Signed-in app copy (ADR-0107 phase B).
const messages = {
  "app.film.output.saveFailed": "Не удалось сохранить черновик Studio. Скопируйте промпт и вставьте в раздел создания.",
  "app.film.output.copied": "Промпт скопирован.",
  "app.film.output.copyHelp": "Скопируйте промпт из текстового поля.",
  "app.film.output.open": "Открыть в Studio",
  "app.film.output.limit": "Полный промпт превышает лимит модели в {max} символов. Используйте внешний процесс, который принимает его; канонические описания сохраняются целиком.",
  "app.film.output.duration": "Модель не поддерживает длину клипа. Выберите совместимый процесс в настройках.",
  "app.film.output.aspect": "Модель не поддерживает формат кадра. Выберите совместимый процесс в настройках.",
  "app.film.output.canvasDuration": "Эта модель не создаёт клипы длиной {seconds} с. Введите в поле «Model» одну из этих: {models}.",
  "app.film.output.canvasAspect": "Эта модель не создаёт формат {aspect}. Введите в поле «Model» одну из этих: {models}.",
  "app.film.output.catalog": "Перед открытием промпта в Studio модель должна быть подтверждена актуальным каталогом.",
  "app.film.output.price": "Выберите нужные референсы в разделе создания. Studio покажет точную цену до нажатия «Сгенерировать»."
};
export default messages;
