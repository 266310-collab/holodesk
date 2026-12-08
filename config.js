// 홀로데스크 설정 파일 — 여기 값만 바꾸면 돼요. (비밀 키는 여기가 아니라 .env 에 넣어요)
export const CONFIG = {
  // 날씨 칸에 쓰는 위치 (도시 좌표). 다른 도시로 바꾸려면 숫자만 바꾸세요.
  weather: { name: "부산", latitude: 35.18, longitude: 129.08 },

  // 손가락 붙임 판정 민감도 (작을수록 더 꽉 붙여야 잡힘)
  pinchOn: 0.28,
  pinchOff: 0.42,
};
