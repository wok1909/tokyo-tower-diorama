# 東京タワー · 芝公園 — 2 × 2 km 3D 디오라마

도쿄타워와 芝公園·増上寺·浜松町 일대 2 × 2 km를 브라우저에서 돌려 볼 수 있는 Three.js 디오라마입니다.
지형은 국토지리원 DEM, 건물은 PLATEAU 실측 모델, 도로·녹지·수계는 OpenStreetMap을 바탕으로 만들었습니다.

![도쿄타워와 芝公園 전경](docs/images/overview.jpg)

| 해 질 녘 | 밤 |
|---|---|
| ![해 질 녘](docs/images/dusk.jpg) | ![밤](docs/images/night.jpg) |
| **겨울** | **浜松町 거리** |
| ![겨울](docs/images/winter.jpg) | ![건물](docs/images/buildings.jpg) |

![걷기 모드](docs/images/street.jpg)

## 빠른 시작

```bash
npm install
npm run all      # data(데이터 병합) + build(번들)
npm run serve    # http://127.0.0.1:8765
```

- `npm run data` — `osm_data.json` · `dem.json` · `plateau.json` · `plateau.bin.gz` → `dist/data.json`, `dist/bldg.b64.txt`
- `npm run build` — `src/` 를 esbuild로 묶어 `index.template.html` 에 넣고 `dist/index.html` 생성
- 페이지는 `data.json` 을 fetch 하므로 파일로 직접 열지 말고 로컬 서버로 여세요.

## 구조

```
src/
  main.js        렌더러 · 카메라 · 후처리 · 건물 셰이더 · 시간대/계절 · 부트 순서
  osm.js         OSM/PLATEAU 데이터 → 지형 마스크 · 건물 메시 · 벽면(plane) 추출 · 나무 배치
  roads.js       도로 그래프 · 노면 · 교차로 · 차선/횡단보도 · 노면 표시
  world.js       지형 높이 · 태양 위치 · 공용 유틸
  facade.js      면 기준 파사드(면마다 정수 칸·층 분할) + 근거리 입체 파사드 · 발코니 · 외부 복도/계단
  trees2.js      수종별 나무 모델(가지 + 잎 카드) · 근거리 상세 / 원거리 경량 전환
  tower.js       도쿄타워
  site.js        타워 주변 정밀 구역
  ninehours.js   9h nine hours 浜松町
  landmarks.js   주요 랜드마크 건물
  konbini.js     편의점(Lawson · FamilyMart · 7-Eleven)
  windows.js · balcony.js · signs.js · props.js · poles.js · street.js · parking.js
                 창틀 · 간판 · 1층 소품 · 전신주/전선 · 가로 시설물 · 코인 주차장
  controls.js    지도 / 걷기 조작
tools/           원본 데이터 → 위 데이터 파일 변환 스크립트 (Python)
```

## 데이터 다시 만들기 (선택)

원본은 저장소에 포함하지 않습니다. 필요할 때 아래에서 받아 `tools/` 스크립트로 변환합니다.

| 데이터 | 원본 | 스크립트 |
|---|---|---|
| 도로·녹지·수계 | OpenStreetMap (Overpass / .osm 추출) | `osm_parse.py` → `build_data.py` |
| 건물 | PLATEAU 東京都23区 CityGML 2020 (`13100_tokyo23-ku_2020_citygml`) | `plateau.py` |
| 지형 | 国土地理院 基盤地図情報 数値標高モデル 5m (DEM5A/5B) | `dem_grid.py` |

## 데이터 출처 · 라이선스

- © OpenStreetMap contributors — [ODbL 1.0](https://opendatacommons.org/licenses/odbl/). OSM에서 가공한 데이터(`osm.json`, `osm_data.json`, `pois.json`, `public.json`)를 배포할 때는 같은 라이선스를 따릅니다.
- 3D 도시 모델: 国土交通省 Project PLATEAU — [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)
- 지형: 国土地理院 基盤地図情報 数値標高モデル — [국토지리원 콘텐츠 이용규약](https://www.gsi.go.jp/kikakuchousei/kikakuchousei40182.html)에 따라 출처 표기

- 지형(`dem.json`): 「基盤地図情報 数値標高モデル 5mメッシュ」（国土地理院）(https://service.gsi.go.jp/kiban/) をもとに作成. 원본을 격자 재샘플링·평활화하여 가공한 것이며, 국토지리원이 작성한 데이터가 아닙니다.

## 코드 라이선스

코드(`src/`, `tools/`, 빌드 파일)는 [MIT License](LICENSE)입니다. 누구나 자유롭게 보고, 고치고, 가져다 쓸 수 있습니다.
지도 데이터 파일은 위의 각 데이터 라이선스를 따릅니다.

## 같이 만들어요

이 프로젝트는 혼자 시작했지만, 누구든 함께 다듬어 주시면 좋겠습니다.
도쿄타워 주변을 실제에 더 가깝게 만드는 일이라면 무엇이든 환영합니다.

- **버그·어색한 곳 제보**: [Issues](../../issues)에 스크린샷과 위치(카메라 프리셋이나 대략적인 장소)를 남겨 주세요.
- **개선 제안**: 건물·간판·나무·도로·야경 등 "실제와 다르다" 싶은 부분, 성능 개선 아이디어 모두 좋습니다.
- **코드 기여**: 저장소를 fork → 브랜치에서 작업 → Pull Request를 보내 주세요. 화면이 바뀌는 변경이면 전·후 스크린샷을 함께 붙여 주시면 리뷰가 빨라집니다.
- **데이터**: OSM의 가게·시설 정보가 틀렸다면 OpenStreetMap 자체를 고쳐 주시는 것도 큰 도움이 됩니다. 다음 데이터 갱신 때 반영됩니다.
