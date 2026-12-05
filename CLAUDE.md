# invi — 모바일 청첩장 서비스

1인 개발 · 포트폴리오 겸 실서비스. 하객 100명 이상 실사용 확보가 목표. `backend/`(Spring Boot, Gradle) · `frontend/`(Vite + React + TS, 에디터 SPA + 하객뷰) · `docker-compose.yml`(로컬 PostgreSQL).
이 파일은 "코드를 어떻게 짜는가"의 원칙만 다룬다. 단계별 절차는 아래 스킬과 `docs/`에 있다.

## 프로젝트 스킬 (`.claude/skills/`) — 해당하면 코드를 쓰기 전에 먼저 연다

| 스킬 | 언제 |
|---|---|
| `invitation-write-path` | 청첩장·RSVP·방명록·미디어를 읽고 쓰는 엔드포인트/서비스, 편집기 저장 경로 |
| `schema-change` | 엔티티·컬럼·제약·enum 변경, Flyway 마이그레이션, 로컬 DB Flyway 오류 |
| `template-design-system` | 테마·파츠·토큰·폰트·봉투, page_data의 design/content 필드 |

## 백엔드 컨벤션 (backend/)

**패키지**: `com.invi.api.<domain>` 기능별(계층별 아님) — domain 하나에 entity·repository·dto를 같이 둔다. `common`(BaseEntity, JPA/Security 설정, 배포 가드), `account`, `invitation`(공동 편집자·`InvitationAccess`·하객 뷰·만료 배치 포함), `template`, `rsvp`, `guestbook`, `media`, `place`. `payment`는 Phase 3 전까지 만들지 않는다.

**엔티티**: 모두 `BaseEntity` 상속(UUID `id`·`createdAt`·`updatedAt` — 외부 노출 리소스라 순차 ID를 숨긴다). Lombok은 `@Getter` + `@NoArgsConstructor(access = PROTECTED)` + `@Builder`/정적 팩토리만. `@Setter`/`@Data` 금지 — 상태 변경은 `publish()`처럼 의도가 드러나는 메서드로. DTO는 `record`. `user`는 예약어라 엔티티명은 `Member`.

**JSONB**: `page_data` 같은 자유 구조는 POJO로 고정하지 않고 `JsonNode`를 그대로 `jsonb`에 저장한다(에디터와 하객뷰가 같은 JSON을 렌더링하므로 백엔드가 스키마를 고정하면 안 된다).

**Jackson 2 / 3 경계 (조용히 깨지는 함정)**: HTTP 레이어는 Jackson 3(`tools.jackson`), Hibernate JSON은 Jackson 2(`com.fasterxml.jackson`). 클래스명이 같아 섞으면 오류 없이 이상한 JSON이 나간다. **엔티티 = Jackson 2 `JsonNode`, 응답 DTO = `@JsonRawValue String`, 요청 → 엔티티 변환은 서비스 레이어**(`InvitationService.toEntityJson()`, `JacksonConfig.entityJsonMapper`).

**삭제 정책**: 방명록처럼 감사 추적이 필요한 데이터는 `deletedAt` 소프트 삭제. 예외로 무료 만료(예식일+10일, `InvitationExpiryService`)는 개인정보 최소 보관이 우선이라 실제로 지우고 R2 이미지는 `MediaLifecycle`로 넘긴다. 기본 dry-run(`docs/INVITATION_EXPIRY.md`).

**스키마 (Flyway)**: 스키마는 `db/migration`으로만 바꾸고 Hibernate는 `ddl-auto: validate`. 엔티티 변경과 같은 커밋에 `V{n}__설명.sql`, 적용된 파일 수정 금지. **enum 값을 바꾸면 그 컬럼 CHECK 제약을 새 마이그레이션에서 다시 만든다**(안 하면 운영에서 500). `baseline-on-migrate`는 모든 프로필에서 꺼져 있다.

**저장 충돌**: `Invitation.version`(`@Version`)은 페이지 저장·예식일·공개·비공개마다 오르고, `PUT /page-data`는 받은 `version`이 다르면 409 `STALE_VERSION`. 편집기 쓰기는 `createInvitationPersistence` 한 가드로 하나씩, 강제 덮어쓰기 없음. 자동 저장은 **비공개(DRAFT)일 때만**(공개 중 저장은 반쯤 입력한 계좌번호를 하객에게 노출한다). 확인 링크(`/r/{token}`)·초대 토큰처럼 버전을 올리면 안 되는 값은 벌크 업데이트로만 쓴다. 상세: `docs/EDITOR_SAVE.md`.

**공동 편집자**: 청첩장당 한 명. 권한은 소유자와 같고 초대·취소·내보내기만 소유자 전용. `lastSavedBy`는 내용이 실제로 바뀔 때만 기록. 상세: `docs/CO_EDITOR.md`.

## page_data 블록 스키마

`Invitation.pageData`(JSONB)는 `{ "blocks": [...] }`. 각 블록은 `id`·`type`·`order`·`visible`·`content`·`style`을 갖고 `content`만 타입별로 다르다. `type`: `hero | gallery | rsvp | map | account | guestbook | countdown`.

- 백엔드는 구조를 검증하지 않는다. 계약의 기준은 프론트 `src/api/types.ts`와 `src/editor/model.ts` 정규화 함수.
- **하객 응답은 숨긴 블록(`visible !== true`)을 서버에서 뺀다** — 공개 JSON은 누구나 읽으므로 렌더러에서만 거르면 숨긴 계좌가 샌다. `GuestPageView` 한 곳에서 공개 청첩장·확인 링크·링크 미리보기·`langVariants`에 같은 규칙. 숨긴 RSVP·방명록은 신규 제출 403, 기존 데이터 보존.
- **편집기는 모르는 필드를 지우지 않는다**(이전 버전 탭이 새 설정을 날리지 않게). `design.look`만 `sanitizeLook` 결과로 남긴다.
- `langVariants`: 블록별 언어 코드(`ko`/`en`) 키의 텍스트 오버라이드만. `hero.content` 선택 필드 규칙은 `blocks/heroDetails.ts`, `map.content.place`는 `blocks/mapPlace.ts` 한 곳.

## 데이터 모델

| 엔티티 | 비고 (필드는 엔티티 클래스 참고) |
|---|---|
| `Member` | provider(LOCAL/KAKAO/GOOGLE)+providerId 유니크. LOCAL은 providerId=이메일, `passwordHash` 사용 |
| `Invitation` | slug(unique)=서브도메인. pageData·langVariants jsonb, `version`, `reviewToken`·`coEditorInviteToken`(unique, nullable), `lastSavedBy`. `expiresAt`은 만료 배치가 쓰지 않는다 |
| `InvitationCollaborator` | 청첩장당 하나(V5) |
| `Template` | 원본은 `frontend/src/editor/themes.json`(에디터와 `TemplateSeeder` 공유). `code`=`category`=`design.theme`. 부팅마다 동기화, 빠진 행은 지우지 않음 |
| `Rsvp` (`rsvp_response`) | 로그인 없이 제출. side·meal nullable(구 클라이언트 호환), 불참이면 meal 저장 안 함 |
| `GuestbookEntry` | `deletedAt` 소프트 삭제 |
| `MediaAsset` | type GALLERY/OG/COVER, `sortOrder`. 만료 시 실제 삭제 |
| `TrackedMediaObject` | R2 잔여 파일 정리용, bucket+r2Key 유니크(`docs/MEDIA_CLEANUP.md`) |

목록 조회에는 항상 끝까지 정해지는 `ORDER BY`를 둔다. 하객 응답은 `createdAt desc, id desc` + DTO에 `createdAt`, 사용자가 정한 순서는 그대로(미디어 `sortOrder`).

## 인증 (JWT + Kakao / Google / 이메일)

- JWT — SPA가 매 요청 `Authorization: Bearer`. 소셜은 `CustomOAuth2UserService`가 `Member` find-or-create → `OAuth2LoginSuccessHandler`가 `{FRONTEND_BASE_URL}/oauth/callback?token=...`로.
- 컨트롤러는 `CurrentMember.requireId(authentication)`으로 memberId를 꺼낸다. 요청 바디로 받지 않는다.
- **소유권**: 청첩장 종속 데이터는 서비스가 `InvitationAccess.requireEditor`(소유자·공동 편집자), 소유자만 할 일은 `requireOwner` → 아니면 403. 빼먹는 게 제일 흔한 실수다. `invitation.getMember()`를 직접 비교하지 않는다.
- **공개 엔드포인트**(`SecurityConfig`): `GET /api/templates/**`, `GET /api/invitations/slug/**`, `GET /api/invitations/slug-available`, `GET /api/invitations/review/*`, `POST /api/invitations/*/rsvps`, `GET`/`POST /api/invitations/*/guestbook`. 그 외 `/api/**`는 로그인 필요(관리용 `.../guestbook/manage`·`GET .../rsvps` 포함), 실패 시 302 대신 401 JSON. 공개 쓰기는 `GuestWriteRateLimiter`, 이메일 로그인·가입은 `AuthRateLimiter`(둘 다 429, `docs/GUEST_RATE_LIMIT.md`·`docs/AUTH_RATE_LIMIT.md`).
- 비밀값은 gitignored `application-local.yml`·`backend/.env`. 로그인 우회용 dev 엔드포인트/시더는 만들지 않는다.

## 외부 연동

- **이미지 (R2)**: presigned PUT 방식 — presign(`requireEditor`) → 프론트가 R2에 직접 PUT → attach로 `MediaAsset`. R2 미설정이면 업로드만 503(앱은 기동). **이미지 참조를 쓰는 새 경로는 `MediaLifecycle.lock()` + `referencesChanged`/`assertUsable`.** 규칙: `docs/PHOTO_UPLOAD.md`, `docs/MEDIA_CLEANUP.md`.
- **예식장 검색 (Kakao Local)**: `GET /api/places/search`(로그인 필요) + `VenueFilter`. 키가 없으면 검색만 503. 카카오맵 유료 API는 켜지 않는다(켜면 과금). 상세: `docs/PLACE_SEARCH.md`.

## 배포

- 배포 프로필(https-test / prod)은 안전 조건을 어기면 시작을 거절한다(`DeploymentChecks`, `HttpsTestDeploymentGuard`, `ProdDeploymentGuard`). **거절되면 가드를 약하게 하지 말고 설정을 고친다.**
- VITE 변수·Docker ARG에 비밀값 금지. 계정당 청첩장 3개(`InvitationQuota`), 이메일 가입은 서버에서도 약관 동의(`agreedToPolicies`) 요구. **무료 플랜만 쓰고 비용이 생길 수 있는 설정은 먼저 묻는다.**
- **`/privacy`·`/terms`는 실제 수집 항목·보관 기간·위탁 업체 문서다.** 수집 필드·삭제 규칙·호스팅을 바꾸면 문구와 `site.ts`의 `POLICY_EFFECTIVE_DATE`를 같이 고친다.
- 빌드만으로 배포 완료라고 하지 않는다. 절차: `docs/HTTPS_TEST_DEPLOY.md`, `docs/PROD_DEPLOY.md`, `docs/LAUNCH_CHECKLIST.md`.

## 프론트엔드 컨벤션 (frontend/)

- `react-router-dom` Data Router(`src/App.tsx`). 라우트를 바꾸면 이 목록도 고친다.
  - 공개: `/`, `/templates`, `/templates/:id`, `/login`, `/oauth/callback`, `/privacy`, `/terms`
  - 로그인(`RequireAuth`): `/create`, `/invitations`, `/e/:id`, `/e/:id/guests`, `/join/:token`
  - 하객용(공통 레이아웃 밖): `/i/:slug`, `/r/:token`
- **하객 기기에서 제3자 요청이 나가지 않게 한다.** 웹폰트는 npm 자체 호스팅(CDN 금지), `blocks/fonts.ts`가 쓰는 것만 지연 로딩.
- **템플릿의 생김새는 데이터다** — `themes.json`과 `part-<slot>-<value>` CSS로만(테마 이름 셀렉터 금지). `template-design-system` 스킬.
- API 베이스는 `VITE_API_BASE_URL`(프록시 없음, 백엔드 CORS는 정확한 Origin만). 실기기 테스트는 `docs/MOBILE_PHOTO_CHECK.md`.

## 테스트

- 백엔드 `./gradlew test`(먼저 `docker compose up -d`). 리포지토리는 `@DataJpaTest`, 컨트롤러는 `@WebMvcTest` 우선 — `@SpringBootTest`를 매번 띄우지 않는다.
- 프론트 `npm test`는 `package.json` `scripts.test`에 **나열된 파일만** 실행 — 새 `*.test.ts`는 목록에 추가. 타입 체크는 `npm run build`.

## Git

[github.com/h-like/invi](https://github.com/h-like/invi) — **public**, 비밀값·실제 개인정보 커밋 금지. 상세: [docs/GIT.md](docs/GIT.md).

- `main` 직접 커밋 금지. 브랜치는 `phase-N/기능명`(Claude 앱의 `claude/...`는 이름을 바꾸지 않음). PR → `/code-review` 통과 후 머지.
- Conventional Commits `<type>(<scope>): <설명>` — type `feat` `fix` `refactor` `test` `chore` `docs`. 빌드·테스트가 통과할 때만 커밋.
- 에이전트 루프: 로컬 커밋·기능 브랜치 push(`wip:` 제외)는 해도 된다. PR 생성/머지·`main` 반영·force-push는 하지 않는다. 루프 커밋은 메시지에 표시(예: `... via TDD loop`).
