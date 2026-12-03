# 탈퇴·청첩장 삭제 요청 수동 처리

출시 체크리스트 3-4의 `필수` 항목이다. 탈퇴·청첩장 삭제 화면이 아직 없어서, 처리방침·약관에 적은 대로 **문의처로 받은 요청을 운영자가 직접 처리**한다. 처리방침은 "확인 후 지체 없이 처리"를 약속한다 — 접수 후 **7일 안**에 끝내는 것을 기준으로 한다.

> 운영 DB를 직접 지우는 절차라 되돌릴 수 없다. **매번 백업(`DB_BACKUP.md`) → 대상 확인 → 삭제 → 확인** 순서를 건너뛰지 않는다. 사진(R2)은 자동 정리가 꺼져 있어 수동으로 지운다.

> **이 절차는 R2 자동 정리(`MEDIA_CLEANUP.md`)가 꺼져 있다는 전제다.** SQL로 직접 지우면 앱이 사진 참조를 바꿀 때 거치는 `MediaLifecycle`(잠금, `referencesChanged`)을 건너뛰어 `tracked_media_object`가 갱신되지 않는다. 정리가 꺼져 있으면 아무 일도 하지 않는 표라 문제없지만, 체크리스트 4-3으로 정리를 켜면 이 절차를 그대로 쓰지 않는다 — 그 전에 앱 경로로 지우는 기능(3-3)을 만들거나, 정리 작업과 겹치지 않게 이 절차를 다시 고친다.

## 요청 종류

| 요청 | 지우는 것 |
|---|---|
| 청첩장 삭제 | 그 청첩장, 응답(RSVP)·방명록·사진, 공동 편집 관계 |
| 회원 탈퇴 | 그 회원이 **소유한** 청첩장 전부(위와 같이) + 다른 청첩장의 공동 편집 관계 + 회원 정보 |
| 하객의 응답·방명록 삭제 | 해당 행만. 먼저 청첩장 회원에게 지워 달라고 안내하고, 회원이 응답하지 않을 때만 운영자가 처리 |

## 1. 접수와 본인 확인

메일 주소만 보고 처리하지 않는다 — 이메일 가입은 메일 소유를 확인하지 않는다.

- **요청 메일이 가입 이메일과 같은 주소에서 왔고**, 아래 중 하나를 확인한다.
  - 회원이 로그인한 상태에서 내 청첩장 목록 화면을 캡처해 보내기(청첩장 슬러그·제목이 DB와 일치)
  - 소셜 로그인 회원: Kakao·Google에서 받은 이메일과 요청 메일 주소가 일치
- 확인이 안 되면 처리하지 않고 위 방법을 다시 안내한다.
- **소유한 청첩장에 공동 편집자가 있으면** 탈퇴·삭제 시 상대도 청첩장을 잃는다고 요청자에게 알리고 다시 확인받는다.
- 이미 공개된 청첩장이면, 예식 전이라면 하객 링크가 바로 404가 된다는 점도 알린다.

접수 기록(날짜, 요청 종류, 회원 id — 이름·이메일은 적지 않는다)은 저장소 밖 개인 메모에 남긴다.

## 2. 백업

`DB_BACKUP.md`대로 덤프를 받는다. 삭제가 잘못됐을 때 되살릴 유일한 수단이다(Neon 시점 복구는 6시간).

## 3. 대상 확인 (읽기만)

Neon 콘솔 SQL Editor에서 실행한다. `<...>`는 직접 채운다.

```sql
-- 회원 찾기
select id, provider, email, name, created_at from member where email = '<요청 메일>';

-- 그 회원이 소유한 청첩장과 딸린 데이터 수
select i.id, i.slug, i.status, i.wedding_date,
       (select count(*) from rsvp_response r where r.invitation_id = i.id) as rsvps,
       (select count(*) from guestbook_entry g where g.invitation_id = i.id) as guestbook,
       (select count(*) from media_asset m where m.invitation_id = i.id) as media,
       (select member_id from invitation_collaborator c where c.invitation_id = i.id) as co_editor
from invitation i where i.member_id = '<회원 id>';

-- 다른 사람 청첩장의 공동 편집자인지
select invitation_id from invitation_collaborator where member_id = '<회원 id>';
```

청첩장 삭제 요청이면 소유한 청첩장 중 **요청된 슬러그만** 대상으로 삼는다. 대상 청첩장 id 목록을 적어 둔다.

### 사진 키 확보 (삭제 전에)

DB를 지우면 어떤 R2 파일이 그 청첩장 것인지 알 수 없게 되므로 **먼저** 확인한다. 업로드 키는 `invitations/{invitationId}/...` 형식이다.

```sql
select r2_key from media_asset where invitation_id = '<청첩장 id>';
-- 다른 청첩장이 이 청첩장의 사진을 참조하지 않는지 (보통 0건)
select id from invitation where id <> '<청첩장 id>' and page_data::text like '%invitations/<청첩장 id>/%';
```

두 번째 결과가 있으면 그 사진은 지우지 않고 남긴다(해당 키만 제외).

## 4. 삭제 (DB)

청첩장마다 한 트랜잭션으로 실행한다. 순서는 만료 배치(`InvitationExpiryTransactions`)와 같다. 서비스가 켜진 채여도 되지만 그 커플이 편집 중이 아닌 시간에 한다.

```sql
begin;
delete from rsvp_response           where invitation_id = '<청첩장 id>';
delete from guestbook_entry         where invitation_id = '<청첩장 id>';
delete from media_asset             where invitation_id = '<청첩장 id>';
delete from invitation_collaborator where invitation_id = '<청첩장 id>';
delete from invitation              where id = '<청첩장 id>';
-- 각 줄의 삭제 건수가 3단계에서 본 수와 같으면
commit;   -- 다르면 rollback;
```

회원 탈퇴면 소유 청첩장을 모두 지운 뒤:

```sql
begin;
delete from invitation_collaborator where member_id = '<회원 id>';  -- 남의 청첩장 공동 편집
delete from member where id = '<회원 id>';
commit;
```

- `invitation.last_saved_by_id`는 `ON DELETE SET NULL`이라 다른 청첩장에 남은 "마지막 저장자" 기록은 자동으로 비워진다.
- `member` 삭제가 외래키 오류로 실패하면 아직 소유한 청첩장이 남은 것이다. `rollback` 후 3단계부터 다시 본다.
- 하객 응답·방명록 한 건 삭제는 `delete from rsvp_response where id = '<id>' and invitation_id = '<청첩장 id>';`처럼 청첩장 id를 함께 건다. 방명록은 화면의 관리자 삭제(소프트 삭제)가 아니라 실제 삭제다.

## 5. 삭제 (사진, R2)

Cloudflare 대시보드 > R2 > 운영 버킷에서 3단계에서 확보한 키(보통 `invitations/<청첩장 id>/` 폴더 전체)를 지운다. 제외해야 할 키가 있으면 그것만 남긴다.

자동 정리(`MEDIA_CLEANUP.md`)를 켠 뒤에는 이 단계 대신 정리 작업에 맡길 수 있지만, 그때도 유예 7일이 지나야 지워지므로 회신 문구에 맞춰 판단한다.

## 6. 확인과 회신

- 3단계의 조회를 다시 실행해 0건인지, 하객 링크 `/i/<slug>`가 404인지 확인한다.
- 요청자에게 처리 완료를 회신한다. 공동 편집자가 있던 청첩장이면 상대에게도 알린다.
- **백업에는 삭제한 데이터가 남는다.** 회신에 "백업본은 보관 기간(체크리스트 4-5) 뒤 삭제된다"는 취지를 적고, 그 기간이 지나면 해당 백업을 지운다.
- 접수 기록에 처리일을 적는다.

## 연습 기록

출시 전에 가짜 계정으로 한 번 해 본다(체크리스트 2단계 8번 — 시험용 계정·청첩장 정리를 이 절차로). 결과를 여기에 한 줄로 적는다.

- (아직 없음)
