# 공동 편집자

소유자가 한 명(보통 예비 배우자)을 초대해 두 계정이 같은 청첩장을 고친다. `invitation_collaborator`(V5, 청첩장당 하나 — `invitation_id` 유니크).

## 초대·수락·내보내기

- 소유자가 `POST /{id}/co-editor/invite`로 일회용 토큰(`coEditorInviteToken`)을 만들어 `/join/{token}`을 보낸다.
- 받은 사람이 로그인한 채 `POST /api/co-editor-invites/{token}/accept`하면 링크가 닫힌다. 소유자 본인 수락, 이미 공동 편집자가 있을 때의 새 초대는 409.
- `DELETE /{id}/co-editor`로 소유자가 내보내거나 공동 편집자가 나간다(즉시 403).

## 권한

- 공동 편집자는 편집·공개·비공개 전환·확인 링크·사진·응답/방명록 관리까지 소유자와 같다(둘 다 같은 혼주라서). 검사는 `InvitationAccess.requireEditor`.
- 소유자 전용(`requireOwner`)은 초대·초대 취소·내보내기뿐이다. 청첩장 삭제 API가 생기면 소유자 전용.
- 계정당 개수(`InvitationQuota`)는 소유한 청첩장만 센다.

## 버전과 동시성

- 토큰은 확인 링크처럼 벌크 업데이트로만 쓴다(`updatable = false` — flush가 사용한 초대를 되살리지 못하게). 관계는 별도 테이블이라 초대·수락·내보내기는 `@Version`을 올리지 않는다.
- 쓰기는 `MediaLifecycle.lock()`으로 동시 수락을 막는다.

## 저장자 (`lastSavedBy`)

- 페이지·예식일·공개 상태가 **실제로 바뀔 때만** 기록한다. 같은 내용 저장에 기록하면 그 자체로 버전이 올라 상대 저장이 괜히 충돌한다.
- 409 `STALE_VERSION`은 상대가 저장했으면 "○○님이 먼저 저장한…", 같은 계정의 다른 탭이거나 Hibernate `@Version`으로 잡힌 경우는 기존 문구.

## 그 밖

- 만료 배치는 공동 편집자 행도 지운다(FK `ON DELETE CASCADE`는 보조).
- UI: `editor/CoEditorPanel.tsx`, `pages/JoinCoEditorPage.tsx`, 내 청첩장 목록(`InvitationDto.role`).
