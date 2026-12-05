// Smart Cut is an English-first preview. These locales translate the Picture check only (machine translation, not yet
// native-reviewed); every other key inherits English through this spread until reviewed translations are added.
import en from '../en/smart-cut.mjs';

export default {
  ...en,
  "app.smartCut.picture.eyebrow": "画面检查 · 在此设备上",
  "app.smartCut.picture.title": "查找场景切换和问题片段",
  "app.smartCut.picture.intro": "逐帧检查你的片段，查找场景切换以及过暗、模糊或静止的片段。在浏览器中运行，不会上传任何内容，也不消耗积分。",
  "app.smartCut.picture.run": "检查画面",
  "app.smartCut.picture.again": "重新检查",
  "app.smartCut.picture.stop": "停止",
  "app.smartCut.picture.running": "检查中… {percent}%",
  "app.smartCut.picture.paused": "此标签页在后台时已暂停。返回此标签页即可继续。",
  "app.smartCut.picture.unreadable": "你的浏览器无法读取此片段的画面，因此无法在此检查。",
  "app.smartCut.picture.shots": "发现的场景切换：{count}",
  "app.smartCut.picture.none": "未发现过暗、模糊或静止的片段。",
  "app.smartCut.picture.kind.dark": "过暗",
  "app.smartCut.picture.kind.blur": "模糊",
  "app.smartCut.picture.kind.frozen": "静止",
  "app.smartCut.picture.split": "同时在场景切换处拆分片段",
  "app.smartCut.picture.apply.one": "剪掉 {count} 个片段",
  "app.smartCut.picture.apply.other": "剪掉 {count} 个片段",
  "app.smartCut.picture.applySplit": "在场景切换处拆分",
  "app.smartCut.picture.limits": "这样会剩下超过 10 个片段或超过 60 秒。请关闭部分剪切后重试。",
};
