// Smart Cut is an English-first preview. These locales translate the Picture check only (machine translation, not yet
// native-reviewed); every other key inherits English through this spread until reviewed translations are added.
import en from '../en/smart-cut.mjs';

export default {
  ...en,
  "app.smartCut.picture.eyebrow": "BILDPRÜFUNG · AUF DIESEM GERÄT",
  "app.smartCut.picture.title": "Szenenwechsel und schlechte Abschnitte finden",
  "app.smartCut.picture.intro": "Sucht deine Clips Bild für Bild nach Szenenwechseln und dunklen, unscharfen oder eingefrorenen Abschnitten ab. Läuft in deinem Browser, lädt nichts hoch und kostet keine Credits.",
  "app.smartCut.picture.run": "Bild prüfen",
  "app.smartCut.picture.again": "Erneut prüfen",
  "app.smartCut.picture.stop": "Stopp",
  "app.smartCut.picture.running": "Prüfe… {percent} %",
  "app.smartCut.picture.paused": "Pausiert, solange dieser Tab im Hintergrund ist. Kehre zu diesem Tab zurück, um fortzufahren.",
  "app.smartCut.picture.unreadable": "Dein Browser kann das Bild dieses Clips nicht lesen, daher lässt es sich hier nicht prüfen.",
  "app.smartCut.picture.shots": "Gefundene Szenenwechsel: {count}",
  "app.smartCut.picture.none": "Keine dunklen, unscharfen oder eingefrorenen Abschnitte gefunden.",
  "app.smartCut.picture.kind.dark": "Dunkel",
  "app.smartCut.picture.kind.blur": "Unscharf",
  "app.smartCut.picture.kind.frozen": "Eingefroren",
  "app.smartCut.picture.split": "Clips auch bei Szenenwechseln teilen",
  "app.smartCut.picture.apply.one": "{count} Abschnitt herausschneiden",
  "app.smartCut.picture.apply.other": "{count} Abschnitte herausschneiden",
  "app.smartCut.picture.applySplit": "An Szenenwechseln teilen",
  "app.smartCut.picture.limits": "Dadurch blieben mehr als 10 Clips oder mehr als 60 Sekunden übrig. Schalte einige Schnitte aus und versuche es erneut.",
};
