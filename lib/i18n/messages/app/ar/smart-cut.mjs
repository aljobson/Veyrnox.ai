// Smart Cut is an English-first preview. These locales translate the Picture check only (machine translation, not yet
// native-reviewed); every other key inherits English through this spread until reviewed translations are added.
import en from '../en/smart-cut.mjs';

export default {
  ...en,
  "app.smartCut.picture.eyebrow": "فحص الصورة · على هذا الجهاز",
  "app.smartCut.picture.title": "اعثر على تغييرات المشاهد والمقاطع السيئة",
  "app.smartCut.picture.intro": "يفحص مقاطعك إطارًا بإطار بحثًا عن تغييرات المشاهد والمقاطع المظلمة أو الضبابية أو المتجمدة. يعمل داخل متصفحك، ولا يرفع أي شيء، ولا يستهلك أي رصيد.",
  "app.smartCut.picture.run": "افحص الصورة",
  "app.smartCut.picture.again": "افحص مرة أخرى",
  "app.smartCut.picture.stop": "إيقاف",
  "app.smartCut.picture.running": "جارٍ الفحص… {percent}%",
  "app.smartCut.picture.paused": "متوقف مؤقتًا ما دامت علامة التبويب هذه في الخلفية. عد إلى علامة التبويب هذه للمتابعة.",
  "app.smartCut.picture.unreadable": "لا يستطيع متصفحك قراءة صورة هذا المقطع، لذا لا يمكن فحصه هنا.",
  "app.smartCut.picture.shots": "تغييرات المشاهد التي عُثر عليها: {count}",
  "app.smartCut.picture.none": "لم يُعثر على مقاطع مظلمة أو ضبابية أو متجمدة.",
  "app.smartCut.picture.kind.dark": "مظلم",
  "app.smartCut.picture.kind.blur": "ضبابي",
  "app.smartCut.picture.kind.frozen": "متجمد",
  "app.smartCut.picture.split": "قسّم المقاطع أيضًا عند تغييرات المشاهد",
  "app.smartCut.picture.apply.one": "قص {count} مقطع",
  "app.smartCut.picture.apply.other": "قص {count} مقاطع",
  "app.smartCut.picture.applySplit": "قسّم عند تغييرات المشاهد",
  "app.smartCut.picture.limits": "سيترك هذا أكثر من 10 مقاطع أو أكثر من 60 ثانية. أوقف بعض القصات وحاول مرة أخرى.",
};
