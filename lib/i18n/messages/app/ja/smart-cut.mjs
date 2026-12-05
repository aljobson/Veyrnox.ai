// Smart Cut is an English-first preview. These locales translate the Picture check only (machine translation, not yet
// native-reviewed); every other key inherits English through this spread until reviewed translations are added.
import en from '../en/smart-cut.mjs';

export default {
  ...en,
  "app.smartCut.picture.eyebrow": "映像チェック · このデバイス上",
  "app.smartCut.picture.title": "シーンの切り替わりと問題のある区間を見つける",
  "app.smartCut.picture.intro": "クリップをフレームごとに調べ、シーンの切り替わりと、暗い・ぼやけた・静止した区間を探します。ブラウザ内で実行され、何もアップロードせず、クレジットもかかりません。",
  "app.smartCut.picture.run": "映像をチェック",
  "app.smartCut.picture.again": "もう一度チェック",
  "app.smartCut.picture.stop": "停止",
  "app.smartCut.picture.running": "チェック中… {percent}%",
  "app.smartCut.picture.paused": "このタブがバックグラウンドの間は一時停止しています。続けるにはこのタブに戻ってください。",
  "app.smartCut.picture.unreadable": "お使いのブラウザではこのクリップの映像を読み取れないため、ここではチェックできません。",
  "app.smartCut.picture.shots": "見つかったシーンの切り替わり：{count}",
  "app.smartCut.picture.none": "暗い・ぼやけた・静止した区間は見つかりませんでした。",
  "app.smartCut.picture.kind.dark": "暗い",
  "app.smartCut.picture.kind.blur": "ぼやけ",
  "app.smartCut.picture.kind.frozen": "静止",
  "app.smartCut.picture.split": "シーンの切り替わりでクリップも分割する",
  "app.smartCut.picture.apply.one": "{count} 区間をカット",
  "app.smartCut.picture.apply.other": "{count} 区間をカット",
  "app.smartCut.picture.applySplit": "シーンの切り替わりで分割",
  "app.smartCut.picture.limits": "この場合、クリップが10本を超えるか、60秒を超えます。いくつかのカットをオフにして、もう一度お試しください。",
};
