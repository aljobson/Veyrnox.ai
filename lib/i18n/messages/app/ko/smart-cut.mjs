// Smart Cut is an English-first preview. These locales translate the Picture check only (machine translation, not yet
// native-reviewed); every other key inherits English through this spread until reviewed translations are added.
import en from '../en/smart-cut.mjs';

export default {
  ...en,
  "app.smartCut.picture.eyebrow": "화면 검사 · 이 기기에서",
  "app.smartCut.picture.title": "장면 전환과 문제 구간 찾기",
  "app.smartCut.picture.intro": "클립을 프레임 단위로 살펴 장면 전환과 어둡거나 흐리거나 정지된 구간을 찾습니다. 브라우저에서 실행되며 아무것도 업로드하지 않고 크레딧도 들지 않습니다.",
  "app.smartCut.picture.run": "화면 검사",
  "app.smartCut.picture.again": "다시 검사",
  "app.smartCut.picture.stop": "중지",
  "app.smartCut.picture.running": "검사 중… {percent}%",
  "app.smartCut.picture.paused": "이 탭이 백그라운드에 있는 동안 일시 중지되었습니다. 계속하려면 이 탭으로 돌아오세요.",
  "app.smartCut.picture.unreadable": "브라우저가 이 클립의 화면을 읽을 수 없어 여기서는 검사할 수 없습니다.",
  "app.smartCut.picture.shots": "찾은 장면 전환: {count}",
  "app.smartCut.picture.none": "어둡거나 흐리거나 정지된 구간을 찾지 못했습니다.",
  "app.smartCut.picture.kind.dark": "어두움",
  "app.smartCut.picture.kind.blur": "흐림",
  "app.smartCut.picture.kind.frozen": "정지",
  "app.smartCut.picture.split": "장면 전환 지점에서 클립도 나누기",
  "app.smartCut.picture.apply.one": "{count}개 구간 잘라내기",
  "app.smartCut.picture.apply.other": "{count}개 구간 잘라내기",
  "app.smartCut.picture.applySplit": "장면 전환 지점에서 나누기",
  "app.smartCut.picture.limits": "클립이 10개를 넘거나 60초를 넘게 됩니다. 일부 컷을 끄고 다시 시도하세요.",
};
