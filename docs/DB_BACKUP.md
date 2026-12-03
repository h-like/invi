# 운영 DB 백업·복구 (Neon)

출시 체크리스트 5-1(백업 절차), 5-2(복구 연습)의 절차다. Neon Free의 시점 복구 기록은 **6시간**뿐이라, 그보다 오래된 상태로 되돌리려면 직접 받은 `pg_dump`가 유일한 수단이다.

> **백업 파일에는 실제 개인정보가 들어 있다**(신랑신부 계정·비밀번호 해시, 하객 이름·메시지·참석 여부, 계좌번호가 든 `page_data`). 저장소 폴더 안에 두지 않고, 메신저·클라우드 공유 폴더에 올리지 않는다. `.gitignore`에 `*.dump`가 있지만 그건 실수 방지일 뿐이다.

## 언제 받나

| 시점 | 이유 |
|---|---|
| 실제 커플에게 링크를 주기 직전 (관문 B) | 첫 실데이터의 기준점 |
| Flyway 마이그레이션이 들어간 배포 직전 | 스키마가 바뀌면 이전 코드로 되돌릴 수 없다 |
| 예식 D-7 | 하객 응답이 가장 많이 쌓인 상태 |
| `INVITATION_EXPIRY_DRY_RUN=false`로 바꾸기 직전 | 실제 삭제는 되돌릴 수 없다 |

예식 기간에는 주 1회 정도 추가로 받는다. 백업은 Neon 무료 사용량(CU-hours)을 조금 쓴다 — 하루에 여러 번 받지 않는다.

## 준비 (한 번)

- Docker Desktop. PostgreSQL 클라이언트를 설치하지 않고 `postgres` 이미지의 `pg_dump`를 쓴다.
- **클라이언트 버전은 서버 메이저 버전 이상**이어야 한다. Neon 콘솔(프로젝트 `invi-prod` > Settings)이나 SQL Editor의 `SELECT version();`으로 서버 버전을 보고, 아래 명령의 `postgres:16-alpine`을 그 메이저 버전으로 바꾼다(예: 서버 17이면 `postgres:17-alpine`).
- 백업 폴더: 저장소 밖, 예: `C:\invi-backups`.
- Neon 콘솔 > Connect에서 **Pooled connection을 끈 직접 연결** 주소를 확인한다(호스트에 `-pooler`가 없는 것). `pg_dump`는 풀러를 거치지 않는 연결을 쓴다. 호스트·DB 이름·사용자만 적어 두고 비밀번호는 적지 않는다.

## 백업 받기

PowerShell에서 실행한다. 비밀번호는 명령줄·환경변수에 넣지 않고 `pg_dump`가 물어볼 때 입력한다(`-it` + `-W`) — 셸 기록과 `docker inspect`에 남지 않게 하기 위해서다.

```powershell
New-Item -ItemType Directory -Force C:\invi-backups
```

```powershell
$stamp = Get-Date -Format "yyyyMMdd-HHmm"
docker run --rm -it -v C:\invi-backups:/backup postgres:16-alpine `
  pg_dump "host=<직접 연결 호스트> dbname=<DB 이름> user=<사용자> sslmode=verify-full sslrootcert=system" `
  -W --format=custom --no-owner --no-acl --file=/backup/invi-prod-$stamp.dump
```

- `sslmode=verify-full sslrootcert=system`: 운영 앱과 같이 인증서를 검증한다. 이미지에 든 시스템 CA를 쓴다.
- `--format=custom`: 압축되고, 복구할 때 표 단위로 고를 수 있다.
- `flyway_schema_history`도 함께 들어간다. 복구본이 어느 마이그레이션까지 적용된 상태인지 알 수 있다.

### 받은 뒤 확인

```powershell
docker run --rm -v C:\invi-backups:/backup postgres:16-alpine pg_restore --list /backup/invi-prod-<stamp>.dump
```

`TABLE DATA` 줄에 `member`, `invitation`, `invitation_collaborator`, `template`, `rsvp_response`, `guestbook_entry`, `media_asset`, `tracked_media_object`, `flyway_schema_history`가 모두 있어야 한다. 파일 크기가 0이거나 목록이 비면 실패로 보고 다시 받는다.

## 복구 연습 (5-2)

로컬 docker DB(`docker compose up -d`, 호스트 포트 5433)에 **별도 DB**를 만들어 복구한다. 개발용 `invi` DB를 덮어쓰지 않는다.

> **복구할 서버는 운영과 메이저 버전이 같거나 높아야 한다.** compose DB는 PostgreSQL 16이다. 운영(Neon)이 17 이상이면 그 덤프에는 16이 모르는 설정(예: `SET transaction_timeout`)이 들어 있어 `pg_restore`가 오류를 내며 일부만 복구한다. 그때는 compose DB 대신 같은 버전의 일회용 컨테이너에 복구한다.
>
> ```powershell
> docker run -d --name invi-restore -e POSTGRES_USER=invi -e POSTGRES_PASSWORD=invi -e POSTGRES_DB=invi_restore -p 5434:5432 postgres:17-alpine
> ```
>
> 아래 명령에서 포트를 `5434`로 바꾸고 1번(`createdb`)은 건너뛴다. 끝나면 5번 대신 `docker rm -f invi-restore`로 지운다. `pg_restore`가 `errors ignored on restore`를 출력하면 실패로 본다.

1. 빈 DB 만들기

   ```powershell
   docker compose exec postgres createdb -U invi invi_restore
   ```

2. 복구하고 걸린 시간 재기

   ```powershell
   Measure-Command { docker run --rm -it -v C:\invi-backups:/backup postgres:16-alpine pg_restore --no-owner --no-acl -h host.docker.internal -p 5433 -U invi -W -d invi_restore /backup/invi-prod-<stamp>.dump }
   ```

   비밀번호는 로컬 개발용(`docker-compose.yml`의 `invi`)이다. 복구 클라이언트도 백업과 같은 메이저 버전 이미지를 쓴다.

3. 확인
   - 표별 행 수를 운영과 비교한다. 운영 쪽은 Neon SQL Editor에서, 복구본은 아래로 본다.

     ```powershell
     docker compose exec postgres psql -U invi -d invi_restore -c "select 'member', count(*) from member union all select 'invitation', count(*) from invitation union all select 'rsvp_response', count(*) from rsvp_response union all select 'guestbook_entry', count(*) from guestbook_entry union all select 'media_asset', count(*) from media_asset"
     ```

   - 앱을 복구본에 붙여 띄운다. Flyway `validate`가 통과하고(`ddl-auto: validate`), 로그인·편집기·하객 화면(`/i/{slug}`)이 열리면 성공이다.

     ```powershell
     cd backend; .\gradlew.bat bootRun --args="--spring.profiles.active=local --spring.datasource.url=jdbc:postgresql://localhost:5433/invi_restore"
     ```

     로컬 로그인은 운영 계정 비밀번호를 알아야 하므로, 본인 테스트 계정으로 확인한다. 사진은 운영 R2 주소를 가리키므로 로컬에서 깨져 보여도 정상이다.

4. 걸린 시간·행 수·확인 결과를 `LAUNCH_CHECKLIST.md` 5-2에 한 줄로 적는다.
5. 복구본을 지운다. 실제 개인정보가 로컬 DB에 남지 않게 한다.

   ```powershell
   docker compose exec postgres dropdb -U invi invi_restore
   ```

## 운영에 되돌려 넣을 때 (실제 사고)

1. **6시간 안이면 먼저 Neon 콘솔의 시점 복구(Restore)를 쓴다.** 덤프보다 빠르고 정확하다.
2. 그보다 오래됐으면 Render 서비스를 먼저 Suspend해 새 쓰기를 막는다.
3. Neon에서 새 브랜치나 새 DB를 만들어 거기에 `pg_restore`한다. 기존 DB를 바로 지우지 않는다 — 덤프 이후의 응답이 거기에만 있다.
4. 복구본을 3번의 방법으로 확인한 뒤 Render의 `DATABASE_JDBC_URL`(과 필요하면 사용자·비밀번호)을 바꾸고 재개한다. 환경변수는 사람이 입력한다.
5. 덤프 이후 생긴 응답·방명록이 사라졌을 수 있다. 해당 커플에게 알린다.

## 무엇이 백업되지 않나

- **사진(R2)**: DB에는 키만 있다. R2 객체를 따로 백업할지는 5-2에서 정한다. 무료 한도(10GB)를 같이 쓰므로 같은 계정에 복사본을 두면 사용량이 두 배가 된다.
- 환경변수·비밀값: Render에만 있다. 사람이 별도로 안전하게 보관한다.

## 보관과 삭제

- 처리방침은 예식일+10일 뒤 삭제를 약속하지만 **삭제 전에 받은 백업에는 그 데이터가 남는다.** 보관 기간은 체크리스트 4-5의 결정을 따르고, 정해지면 이 절에 적는다.
- 그 전까지는 최근 백업 3개만 남기고 오래된 파일은 지운다. 만료 삭제를 켠 뒤에는 삭제된 커플의 데이터가 든 백업이 보관 기간을 넘기지 않게 한다.
