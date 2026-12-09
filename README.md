# /dev/school

중학교 정보보호 동아리 '블루랜턴' 관제실에서 리눅스 명령으로 사건을 조사하고, 웹 취약점의 원인을 찾아 고치는 브라우저 학습 게임.

## 실행

ES 모듈과 `fetch` 를 쓰기 때문에 파일을 더블클릭하면 안 열린다. 폴더에서 로컬 서버를 켜고 연다.

```bash
python -m http.server 8000
# 브라우저에서 http://localhost:8000
```

GitHub Pages 에 올릴 때는 이 폴더를 그대로 저장소 루트(또는 docs/)에 두면 된다. 빌드 과정은 없다.

## 시즌 1 · 1장 (MVP)

| 사건 | 제목 | 배우는 명령 | 배우는 개념 |
|---|---|---|---|
| 00 | 첫 출근 | pwd, ls, ls -a, cat, tail | 숨김 파일, 로그 읽기 |
| 01 | 굵어진 공지 | grep -n | innerHTML 과 textContent |
| 02 | 검색창의 메아리 | grep -rn | source 와 sink, 주소에서 온 값 |
| 03 | 프로필 링크의 함정 | find -name, diff | 주소 허용 목록 |
| 04 | NULL 의 첫 경고 | wc -l, grep -c | 저장형 XSS, eval 금지 |

1장을 끝내면 게임 밖 합법 실습장 과제(OverTheWire Bandit, PortSwigger Academy)와 블로그 풀이 1편으로 2장 관문을 연다.

## 안전 원칙

- 게임 속 공격은 종류·흐름·결과만 보여준다. 실제로 동작하는 공격 코드는 화면과 데이터에 없다. 로그의 위험한 입력은 `[가려짐: …]` 으로 표시한다.
- 패치 테스트에 쓰는 입력은 난독화된 `answers.dat` 안에만 있고, 이 페이지와 분리된 sandbox iframe 에서만 실행된다.
- 허락 없이 실제 사이트에 시험하는 건 정보통신망법 위반이다. 직접 해보는 실습은 합법 실습장에서만.

## 폴더

```
index.html          화면 뼈대
css/style.css       스타일
js/main.js          시작 · 타이틀
js/game.js          게임 본체 (셸 · 판정기 · 화면 · 3D 연결)
js/case-runner.js   사건 진행 · 판정 (DOM 없이 동작, node 로 테스트 가능)
js/shell/           가상 파일시스템과 리눅스 명령
js/apps/            터미널 · 코드 보기 · 메신저 · 증거 보드 · 모달
js/render/room.js   Three.js 3D 관제실 (그림 파일 없이 절차적으로 생성)
js/sandbox.js       패치 시험용 격리 화면
data/               사건 데이터 · 도감 · 난독화된 정답
vendor/three/       Three.js r187 (CDN 없이 동작)
```
