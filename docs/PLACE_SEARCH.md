# 예식장 검색 (Kakao Local)

`com.invi.api.place`. 오시는 길의 주소는 실제 장소를 검색해 고르는 것이 기본이다.

## 흐름

- 편집기 `VenueSearch` → `GET /api/places/search?query=`(로그인 필요, API 쿼터 보호) → 서버가 Kakao 키워드 검색을 최대 3페이지 읽고 `VenueFilter`로 예식 장소만 남긴다.
  - 남김: 카테고리 `예식장`·`웨딩홀`·`호텔`·`컨벤션`·`연회장` 등. 뷔페/문화시설로 분류된 홀은 이름에 `웨딩`·`예식`·`컨벤션`·`볼룸`이 있을 때만.
  - 제외: 드레스·스튜디오·주차장·모텔 등.
- 고르면 `map.content.place`(`id`·`name`·`address`·`lat`·`lng`)와 `address`(도로명 우선)가 함께 바뀐다. 읽기·검증은 `frontend/src/blocks/mapPlace.ts` 한 곳.

## 예식장이 아닌 곳

- 결과 아래 "모든 장소에서 찾기"가 `scope=all`(필터 없이 첫 페이지)로 성당·레스토랑·공간대여 등을 찾는다. 실제 장소라 링크가 정확하다.
- 어디에도 없으면 "주소 직접 입력"(`manualAddressPatch`: `place`를 `null`로). 편집기는 확인되지 않은 주소라고 계속 경고한다.

## 하객 화면

- `place`가 있고 `address`와 같을 때만 카카오맵 버튼이 그 장소(`map.kakao.com/link/map/{id}`)를 연다. 아니면 주소 검색.
- 지도 SDK·타일 같은 제3자 요청은 내지 않는다(링크만).

## 공개 조건

- 오시는 길이 보이면 식장 이름과 주소가 있어야 공개된다(`publishIssues`). 검색 확인 여부는 막지 않는다 — 검색으로 찾을 수 없는 예식 장소가 있어서다.

## 키·한도·비용

- Kakao Developers 앱 `wedding-invite`의 전용 REST API 키(`invi-venue-search`, 카카오맵 사용 ON). 로컬은 `backend/.env`(gitignored)의 `KAKAO_REST_API_KEY`를 `spring.config.import`로 읽고, 운영은 같은 이름의 Render 환경변수(사용자가 직접 입력, `PROD_DEPLOY.md`).
- 키가 없으면 앱은 뜨고(경고 로그) 검색만 503, 편집기는 오류와 함께 "주소 직접 입력"을 보여 준다.
- 그 앱의 "유료 API > 카카오맵"은 **사용 안 함** — 무료 한도(키워드 검색 하루 100,000건)를 넘으면 429로 막힐 뿐 청구되지 않는다. 켜면 건당 2원이므로 켜지 않는다.
- `PlaceSearchGuard`: 계정당 10분 30회(429), 한국 날짜 기준 하루 Kakao 호출 50,000건(503), 같은 검색 1시간 캐시(`invi.place-search.*`, 메모리·단일 인스턴스 가정).
