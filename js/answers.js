// 정답·판정 데이터는 사건 파일과 분리해서 난독화해 둔다 (스포일러 방지용, 보안용 아님).
// 만든 사람도 무심코 정답을 보지 않게 하려는 장치다.
const KEY = 'dev/school::blue-lantern';

export function decode(b64) {
  const bin = atob(b64.trim());
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  const k = new TextEncoder().encode(KEY);
  for (let i = 0; i < bytes.length; i++) bytes[i] ^= k[i % k.length];
  return JSON.parse(new TextDecoder().decode(bytes));
}

export function encode(obj) {
  const bytes = new TextEncoder().encode(JSON.stringify(obj));
  const k = new TextEncoder().encode(KEY);
  for (let i = 0; i < bytes.length; i++) bytes[i] ^= k[i % k.length];
  let bin = '';
  bytes.forEach((b) => (bin += String.fromCharCode(b)));
  return btoa(bin);
}
