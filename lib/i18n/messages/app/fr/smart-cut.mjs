// Smart Cut is an English-first preview. These locales translate the Picture check only (machine translation, not yet
// native-reviewed); every other key inherits English through this spread until reviewed translations are added.
import en from '../en/smart-cut.mjs';

export default {
  ...en,
  "app.smartCut.picture.eyebrow": "VÉRIFICATION DE L’IMAGE · SUR CET APPAREIL",
  "app.smartCut.picture.title": "Trouver les changements de plan et les passages défectueux",
  "app.smartCut.picture.intro": "Parcourt vos clips image par image pour repérer les changements de plan et les passages sombres, flous ou figés. S’exécute dans votre navigateur, n’envoie rien et ne coûte aucun crédit.",
  "app.smartCut.picture.run": "Vérifier l’image",
  "app.smartCut.picture.again": "Vérifier à nouveau",
  "app.smartCut.picture.stop": "Arrêter",
  "app.smartCut.picture.running": "Vérification… {percent} %",
  "app.smartCut.picture.paused": "En pause tant que cet onglet est en arrière-plan. Revenez sur cet onglet pour continuer.",
  "app.smartCut.picture.unreadable": "Votre navigateur ne peut pas lire l’image de ce clip, il ne peut donc pas être vérifié ici.",
  "app.smartCut.picture.shots": "Changements de plan trouvés : {count}",
  "app.smartCut.picture.none": "Aucun passage sombre, flou ou figé trouvé.",
  "app.smartCut.picture.kind.dark": "Sombre",
  "app.smartCut.picture.kind.blur": "Flou",
  "app.smartCut.picture.kind.frozen": "Figé",
  "app.smartCut.picture.split": "Diviser aussi les clips aux changements de plan",
  "app.smartCut.picture.apply.one": "Couper {count} passage",
  "app.smartCut.picture.apply.other": "Couper {count} passages",
  "app.smartCut.picture.applySplit": "Diviser aux changements de plan",
  "app.smartCut.picture.limits": "Cela laisserait plus de 10 clips ou plus de 60 secondes. Désactivez certaines coupes et réessayez.",
};
