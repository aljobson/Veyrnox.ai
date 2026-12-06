// Smart Cut is an English-first preview. These locales translate the Picture check only (machine translation, not yet
// native-reviewed); every other key inherits English through this spread until reviewed translations are added.
import en from '../en/smart-cut.mjs';

export default {
  ...en,
  "app.smartCut.picture.eyebrow": "REVISIÓN DE IMAGEN · EN ESTE DISPOSITIVO",
  "app.smartCut.picture.title": "Encuentra cambios de escena y tramos defectuosos",
  "app.smartCut.picture.intro": "Revisa tus clips fotograma a fotograma en busca de cambios de escena y tramos oscuros, borrosos o congelados. Se ejecuta en tu navegador, no sube nada y no cuesta créditos.",
  "app.smartCut.picture.run": "Revisar la imagen",
  "app.smartCut.picture.again": "Revisar de nuevo",
  "app.smartCut.picture.stop": "Detener",
  "app.smartCut.picture.running": "Revisando… {percent} %",
  "app.smartCut.picture.paused": "En pausa mientras esta pestaña está en segundo plano. Vuelve a esta pestaña para continuar.",
  "app.smartCut.picture.unreadable": "Tu navegador no puede leer la imagen de este clip, así que no se puede revisar aquí.",
  "app.smartCut.picture.shots": "Cambios de escena encontrados: {count}",
  "app.smartCut.picture.none": "No se encontraron tramos oscuros, borrosos ni congelados.",
  "app.smartCut.picture.kind.dark": "Oscuro",
  "app.smartCut.picture.kind.blur": "Borroso",
  "app.smartCut.picture.kind.frozen": "Congelado",
  "app.smartCut.picture.split": "Dividir también los clips en los cambios de escena",
  "app.smartCut.picture.apply.one": "Cortar {count} tramo",
  "app.smartCut.picture.apply.other": "Cortar {count} tramos",
  "app.smartCut.picture.applySplit": "Dividir en los cambios de escena",
  "app.smartCut.picture.limits": "Eso dejaría más de 10 clips o más de 60 segundos. Desactiva algunos cortes e inténtalo de nuevo.",
};
