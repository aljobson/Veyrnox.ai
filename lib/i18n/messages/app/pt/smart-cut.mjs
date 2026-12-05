// Smart Cut is an English-first preview. These locales translate the Picture check only (machine translation, not yet
// native-reviewed); every other key inherits English through this spread until reviewed translations are added.
import en from '../en/smart-cut.mjs';

export default {
  ...en,
  "app.smartCut.picture.eyebrow": "VERIFICAÇÃO DE IMAGEM · NESTE DISPOSITIVO",
  "app.smartCut.picture.title": "Encontre mudanças de cena e trechos ruins",
  "app.smartCut.picture.intro": "Analisa seus clipes quadro a quadro em busca de mudanças de cena e trechos escuros, desfocados ou congelados. Roda no seu navegador, não envia nada e não custa créditos.",
  "app.smartCut.picture.run": "Verificar a imagem",
  "app.smartCut.picture.again": "Verificar de novo",
  "app.smartCut.picture.stop": "Parar",
  "app.smartCut.picture.running": "Verificando… {percent}%",
  "app.smartCut.picture.paused": "Em pausa enquanto esta aba está em segundo plano. Volte a esta aba para continuar.",
  "app.smartCut.picture.unreadable": "Seu navegador não consegue ler a imagem deste clipe, então ele não pode ser verificado aqui.",
  "app.smartCut.picture.shots": "Mudanças de cena encontradas: {count}",
  "app.smartCut.picture.none": "Nenhum trecho escuro, desfocado ou congelado encontrado.",
  "app.smartCut.picture.kind.dark": "Escuro",
  "app.smartCut.picture.kind.blur": "Desfocado",
  "app.smartCut.picture.kind.frozen": "Congelado",
  "app.smartCut.picture.split": "Dividir também os clipes nas mudanças de cena",
  "app.smartCut.picture.apply.one": "Cortar {count} trecho",
  "app.smartCut.picture.apply.other": "Cortar {count} trechos",
  "app.smartCut.picture.applySplit": "Dividir nas mudanças de cena",
  "app.smartCut.picture.limits": "Isso deixaria mais de 10 clipes ou mais de 60 segundos. Desative alguns cortes e tente novamente.",
};
