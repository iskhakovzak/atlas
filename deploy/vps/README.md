# Atlas VPS — 31 October 2026

Production: `https://atlasmarket.uz`, Contabo `207.244.243.70`. Cloudflare owns DNS; the apex is DNS only to avoid the previously observed ECH connection resets. `www` redirects to the apex. `gw` and mail records were not edited. The first VPS project, Funded Lime, remains independent.

The production image sets `ATLAS_AMAZON_US_VPS_DIRECT=1` to use Contabo's US egress as the secondary Amazon US route. Override it with `0` when running outside the US. Amazon must still confirm the warehouse ZIP before imports can use the quoted price. Since 8 December 2026 the same flag sends amazon.de to the VPS first and then to the Tashkent gateway. Its price comes from the Berlin postcode and the `i18n-prefs=EUR` cookie, not from the egress address.

`ATLAS_OH_POLLY_US_VPS_DIRECT=1` uses the same US egress for Oh Polly US, first for public Shopify data. Override it with `0` outside the US.

`ATLAS_TARGET_US_VPS_DIRECT=1` routes Target US product pages and the public RedSky product service through Contabo first. Set it to `0` when running outside the US.

## Runtime and storage

- `/opt/atlas/compose.yml`: `atlas-web`, Node 22 + the **production** Vinext server; no Wrangler dev process. Automatic Docker restart, non-root user, 2 CPU / 2 GiB ceiling, loopback-only port 18792.
- `/opt/atlas/source`: source of the first manual build (31 October 2026). Since then `atlas-main-deploy` builds `atlas-web:main-<commit>` from GitHub main and rewrites the image line of `/opt/atlas/compose.yml`.
- `/opt/atlas/data/atlas.sqlite`: persistent SQLite, WAL, busy timeout, atomic D1-compatible batches. `scripts/vps-bindings.mjs` implements the D1 operations used by Atlas. Application API, identity checks, projections and server pricing stay intact.
- `/opt/atlas/data/objects`: private document objects. Existing authenticated routes still authorize every read. Keys are hashed into opaque filenames; writes use an atomic rename.
- `/opt/atlas/config/environment.json`: integration configuration, file mode 0600, readable inside the container through a read-only mount. Never print, archive into source, or commit this file.
- `ATLAS_OPERATOR_EMAIL` is the owner's address in the runtime configuration (not repeated in the repository). Administrator access still requires a verified sign-in with that exact email. Google and Telegram are configured; email OTP, phone and Apple were not configured on the old site and are not claimed to work.

The owner requested a fresh launch. Old Sites: 26 application tables cleared and 4 R2 objects deleted; account/session/order/document reads verified empty. Its audience is now owner-only custom access, all 17 environment entries removed, and the temporary maintenance endpoint removed from the active deployment. The platform deployment remains provisioned; it is no longer the public application. No old customer accounts, orders or documents were migrated. The new authentication secret invalidates old sessions.

The fresh catalog has `bundledSyncDisabled=true`, so reading it does not restore demo cards. Existing stored catalogs without this optional flag remain compatible.

## Shared edge (обновлено 8.12.2026)

Порты 80/443 держит общий Caddy другого проекта (`prop-deskos-edge-1`, сеть `prop-deskos_default`). Маршрут Atlas — файл `/opt/edge/sites/atlas.caddy`, его подключает конфигурация этого Caddy; правится он на сервере, в репозитории его нет. Прежняя схема (`atlas-edge.service`, `watch-edge.py`, `atlas.Caddyfile`, дописывание маршрута в чужой Caddyfile) выведена из работы, файлы удалены 8.12.2026.

Маршрут обязан сохранять:

- `reverse_proxy atlas-web:3000` с `header_up Host atlasmarket.uz`, `header_up X-Forwarded-Host atlasmarket.uz`, `header_up X-Forwarded-Proto https`;
- `header_up CF-Connecting-IP {remote_host}`. Сервер берёт адрес клиента из этого заголовка (лимиты входа и защита от перебора, `lib/auth/server.ts`). Caddy должен перезаписывать заголовок адресом соединения: без этой строки все клиенты выглядят одним адресом, а заголовок клиента прошёл бы как есть;
- `www.atlasmarket.uz` → постоянное перенаправление на `https://atlasmarket.uz{uri}`, `request_body max_size 10MB`, `encode zstd gzip`, `header -Server`.

Перезапуск общего Caddy затрагивает оба сайта; окончательное владение общей конфигурацией согласуется с владельцем другого проекта.

## Deployment from GitHub main

`atlas-main-deploy.timer` checks `refs/heads/main` of `iskhakovzak/atlas` three minutes after the previous check completes. The VPS reads GitHub over HTTPS, builds a clean `git archive` of the exact commit and gives the Docker image that commit's revision label. The installed service and smoke test come from the files in this directory. A change to those files takes effect after reinstalling the service files from the reviewed commit.

The release must include the catalog changes from PR #138. The VPS builds and checks the production bundle, runs lint, TypeScript and the test suite in a container without network access, then starts a canary on a random loopback port with temporary SQLite and no production mounts. The read-only smoke checks the homepage, guest authentication refusal, catalog API and server-rendered catalog, including sort restored from the URL, filter controls, loaded styles and the deal badge when a visible card qualifies. The same HTTP checks run on loopback and public HTTPS after promotion. Candidate validation reserves a 4 GiB container limit and requires 5 GiB of host memory available before starting.

The service shares `/opt/atlas/.compose-update.lock` with manual releases. It checks that GitHub still points at the built SHA and that Compose and the active container are the versions it read before the build. Only the Atlas `web` service is recreated. State, integration configuration and the edge network use the existing mounts and connections. A failed production check restores the previous image. The journal records the full SHA and outcome. A failed SHA is eligible for another automatic attempt after 30 minutes. A new main commit can proceed on the next tick.

Applied SQL files must stay byte-identical. For new SQL files the deployer runs the existing backup service before promotion. Keep new migrations compatible with the previous image for rollback.

После успешной выкладки (8.12.2026) `deploy-main.sh` оставляет три образа Atlas: работающий, образ для отката (`atlas-rollback:previous`) и один более ранний. Остальные теги `atlas-web:*` и висящие образы с меткой источника Atlas удаляются; ошибка удаления выкладку не прерывает. Кэш сборок Docker общий с другим проектом, скрипт его не чистит; при нехватке места владелец решает вручную (`docker system df`).

### Install and operate

From a verified checkout of GitHub main on the VPS:

~~~sh
install -d -m 0755 /usr/local/lib/atlas-main-deploy
install -m 0755 deploy/vps/deploy-main.sh /usr/local/lib/atlas-main-deploy/
install -m 0644 deploy/vps/smoke-deployment.py /usr/local/lib/atlas-main-deploy/
install -m 0644 deploy/vps/atlas-main-deploy.{service,timer} /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now atlas-main-deploy.timer
systemctl start atlas-main-deploy.service
~~~

Use `systemctl list-timers atlas-main-deploy.timer --all` to inspect the schedule and `journalctl -u atlas-main-deploy.service -n 100 --no-pager` for the outcome. To retry the current SHA before the cooldown expires, run `/usr/local/lib/atlas-main-deploy/deploy-main.sh --retry` as root. A successful deployment of the same SHA is a no-op on subsequent checks.

Pause the timer with `systemctl disable --now atlas-main-deploy.timer` before a manual rollback. The previous working Compose file is in `/var/lib/atlas-main-deploy/previous-compose.yml` and its image is held as `atlas-rollback:previous`. With the same Compose update lock held, read the image from the saved Compose file, retag the rollback image with that name if necessary, restore the saved Compose file and recreate only `web`. Verify public HTTPS before re-enabling the timer. Resume automatic deployment after the corrective commit is in main.

The image workdir must remain `/srv/atlas`. The Linux build checks that the homepage and `/app` resolve to distinct chunks and that hashed JS/CSS have precompressed assets. Atlas is hosted on the VPS. The prior Sites service remains separate.

## Scheduled catalog stock

`atlas-catalog-stock.timer` runs the stock-only check two minutes after each completed run. The service runs `scripts/vps-catalog-stock.mjs` inside `atlas-web`. The script signs the loopback request using the existing `ATLAS_CATALOG_REFRESH_SECRET` from the mounted runtime configuration. Its journal contains counts and statuses only. Each pass checks a bounded batch of due cards, with at most one listing per merchant. Explicitly sold-out cards leave the public feed but retain their drafts and can return after an available snapshot.

Install the two unit files from this directory after deploying the corresponding image, then run `systemctl daemon-reload`, `systemctl enable --now atlas-catalog-stock.timer` and `systemctl list-timers atlas-catalog-stock.timer --no-pager`. Review results using `journalctl -u atlas-catalog-stock.service --no-pager -n 10`. Disable the timer before rolling back to a build without `/api/internal/catalog-stock`.

## Почасовое обновление каталога и монитор импорта (8.12.2026)

Раньше почасовой вызов `/api/internal/catalog-refresh` шёл с таймера на выведенном из работы сервере UpCloud (`deploy/upcloud/atlas-catalog-refresh.*`), а Cloudflare Worker `workers/catalog-refresh` указывал на старый адрес Sites; монитор импорта (`workers/import-monitor`) не был развёрнут. Оба Worker удалены из репозитория, юниты UpCloud больше не используются. Теперь оба вызова делают таймеры этого сервера, по образцу `atlas-catalog-stock`: скрипт выполняется внутри `atlas-web` (`docker exec`), подписывает запрос на `http://127.0.0.1:3000` секретом из смонтированной конфигурации (`scripts/vps-internal-job.mjs`) и пишет в журнал только счётчики и статусы.

- `atlas-catalog-refresh.timer` — раз в час (случайная задержка до 5 минут): `scripts/vps-catalog-refresh.mjs` → `/api/internal/catalog-refresh` с `ATLAS_CATALOG_REFRESH_SECRET`. Маршрут проверяет карточки, которым пора, проводит задания Bright Data в учёт и удаляет партию старых сканов паспортов. Проверка наличия каждые 2 минуты держит ту же аренду, поэтому ответ 409 повторяется каждые 15 секунд до трёх минут.
- `atlas-import-monitor.timer` — каждые 10 минут: `scripts/vps-import-monitor.mjs` → `/api/internal/import-monitor` с отдельным `ATLAS_IMPORT_MONITOR_SECRET`. Запрос передаёт `X-Forwarded-Host: atlasmarket.uz` и `X-Forwarded-Proto: https` (сервер доверяет им для своих имён, `VINEXT_TRUSTED_HOSTS`), поэтому маршрут считает вызов рабочим сайтом и отправляет владельцу 🔴/🟢 о шлюзе и сводку в 10:00 по Ташкенту.

В журнале задания status=415 означает ожидаемый ответ шлюза на пустой POST. После сбоя запрос повторяется через секунду. Поле attempts показывает число запросов, ms показывает общее время с ожиданием. Состояние recovering означает первую успешную проверку после сбоя. Бот подтвердит восстановление при следующей успешной плановой проверке. Для публичных GET поддерживаемых магазинов без региональных ограничений образ включает ATLAS_US_VPS_FALLBACK=1. Для возврата прежнего маршрута задайте ATLAS_US_VPS_FALLBACK=0 в окружении контейнера.

Установка — в разделе «Установка таймеров 8.12.2026» ниже. Перед откатом на сборку без `scripts/vps-catalog-refresh.mjs` и `scripts/vps-import-monitor.mjs` отключите оба таймера.

### Установка таймеров 8.12.2026

1. Секрет монитора (один раз, лучше до выкладки: новая сборка пересоздаст контейнер и прочитает его). Значение не выводится:

~~~sh
python3 - <<'PY'
import json, secrets
path = '/opt/atlas/config/environment.json'
with open(path, 'r+', encoding='utf-8') as file:
    data = json.load(file)
    if str(data.get('ATLAS_IMPORT_MONITOR_SECRET', '')).strip():
        print('ATLAS_IMPORT_MONITOR_SECRET already set')
    else:
        data['ATLAS_IMPORT_MONITOR_SECRET'] = secrets.token_hex(32)
        file.seek(0); json.dump(data, file, indent=2); file.truncate()
        print('ATLAS_IMPORT_MONITOR_SECRET added')
PY
~~~

   Если сборка с этими скриптами уже работает, перечитайте конфигурацию перезапуском под замком выкладки: `flock /opt/atlas/.compose-update.lock docker restart atlas-web`.

2. После того как `atlas-main-deploy` выложил коммит с этими файлами, установите юниты из выложенной ревизии:

~~~sh
rev=$(cat /var/lib/atlas-main-deploy/deployed-revision)
tmp=$(mktemp -d)
git --git-dir=/var/lib/atlas-main-deploy/repository.git archive "$rev" deploy/vps | tar -x -C "$tmp"
docker exec atlas-web sh -c 'test -f scripts/vps-catalog-refresh.mjs && test -f scripts/vps-import-monitor.mjs' \
  && echo 'scripts present' || echo 'STOP: atlas-web does not run the new build yet'
install -m 0644 "$tmp"/deploy/vps/atlas-catalog-refresh.{service,timer} "$tmp"/deploy/vps/atlas-import-monitor.{service,timer} /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now atlas-catalog-refresh.timer atlas-import-monitor.timer
systemctl start atlas-import-monitor.service atlas-catalog-refresh.service
journalctl -u atlas-import-monitor.service -u atlas-catalog-refresh.service -n 20 --no-pager
systemctl list-timers 'atlas-*' --no-pager
rm -rf "$tmp"
~~~

   В журнале ожидается `atlas_import_monitor` с `"live":true` и `atlas_catalog_refresh` с `"outcome":"success"`. `"stage":"http_401"` у монитора значит, что контейнер ещё не прочитал новый секрет (шаг 1).

## Backups and verification

`atlas-backup.timer` runs at 02:15 UTC with up to 120 s jitter, retaining seven days in `/opt/atlas/backups`. The backup includes an online SQLite snapshot (integrity checked), private objects and configuration; files are root-private. Object copying is not transactionally synchronized with database writes; pause document writes for a strict point-in-time restore. Off-server backup is not configured.

Validated: 1160 tests, lint, default Worker build, VPS Linux build and chunk check; public HTTPS, www redirect, homepage/catalog/stores/cart/login, 82 page assets, API 401 without a session, missing asset 404 without year-long caching, signed background batch 200 with zero work. Real eBay import returned 82 variants; browser verified photos, stock, sizes and a color price change from $25 to $40. A real Nike import returned 80 variants. Hashed static assets return public, max-age=31536000, immutable. Full interactive Google sign-in to the operator account remains a manual verification; the provider redirect, PKCE and correct callback origin were verified. Test browser tabs and the temporary local/staging servers were closed.

## Копия вне сервера (10.12.2026)

Ночной архив содержит `config/environment.json` (секреты прода), поэтому сам архив наружу не выдаётся. ПК владельца в Ташкенте забирает тот же архив без `config/`.

- Пользователь `atlas-offsite` с заблокированным паролем. В `/var/lib/atlas-offsite-home/.ssh/authorized_keys` — одна строка `restrict,command="/usr/local/sbin/atlas-offsite-entry" <ключ ПК atlas_offsite_backup>`.
- `atlas-offsite-entry` пропускает только `latest` и `stream atlas-YYYYMMDD-HHMMSS.tar.gz`. В `/etc/sudoers.d/atlas-offsite` разрешено только `/usr/local/sbin/atlas-offsite-backup`.
- `atlas-offsite-backup` (оба файла лежат здесь же, ставятся `install -m 0755 -o root`) отдаёт архив без `config/`. Он ведёт журнал `/var/lib/atlas-offsite/pulls.log` и `last-pull` и пишет отметку `backup:offsite` в `market_settings`. `backup.py` пишет такую же отметку `backup:server`. Обе видны в админке, вкладка «Система».
- На ПК задача планировщика «Atlas Offsite Backup» каждый день в 08:30 запускает `C:\Users\WS\AtlasBackups\pull-atlas-backup.ps1`. Скрипт проверяет архив `tar -t`, хранит 14 копий и ведёт журнал `pull.log`.
- Сторож шлёт тревогу раз в сутки, если ночному архиву больше 30 часов или ПК не забирал копию больше 50 часов.

Восстановление: распаковать архив и остановить `atlas-web`. Затем положить `data/atlas.sqlite` в `/opt/atlas/data/` (владелец `ubuntu`) и запустить контейнер. Секреты берутся из `environment.json` на сервере или из отдельного хранилища владельца.

## Сторож сервера (3.11.2026)

`atlas-watchdog.timer` каждые 2 минуты запускает `/opt/atlas/watchdog.py` (`deploy/vps/watchdog.py`). Он появился после аварии 3.11.2026: Redis другого проекта на общем сервере разросся до 10,6 ГБ памяти и 151 ГБ незавершённых снимков, диск заполнился, сайт перестал отвечать.

- Диск занят больше чем на 85 %: удаляет снимки Redis `temp-*.rdb` и `temp-rewriteaof-*.aof` старше 2 часов, старые образы и архивы Atlas, журнал больше 200 МБ. Базы, `dump.rdb`, `appendonly` и чужие контейнеры не трогает. С 8.12.2026 не чистит кэш сборок Docker: он общий с другим проектом, и ограничить очистку кэшем Atlas нельзя.
- Здоровье проверяет лёгким `GET /api/auth/methods` с `Host: atlasmarket.uz` (как `deploy-main.sh`), а не главной страницей с каталогом.
- Atlas не ответил 3 проверки подряд: перезапускает `atlas-web` под тем же замком, что и выкладка (`/opt/atlas/.compose-update.lock`). Пока идёт выкладка, перезапуск откладывается: она сама возвращает прежний образ при сбое, а счётчик сохраняется до следующей проверки.
- Шлёт в Telegram владельцу (тот же адрес, что у монитора импорта), не чаще раза в час на каждую проблему, и отдельно — когда проблема ушла:
  - диск занят от 90 %;
  - свободной памяти меньше 700 МБ (с тремя самыми тяжёлыми контейнерами);
  - есть контейнер без лимита памяти;
  - Atlas не отвечает две проверки подряд (около 4 минут). Одна медленная проверка — не повод: 8.12.2026 так срабатывал почасовой `drop_caches` в `/etc/cron.hourly/free`, он перенесён в `/root/disabled-cron/`.
- `python3 /opt/atlas/watchdog.py --dry-run` показывает состояние и ничего не меняет.

У контейнера Atlas стоит `oom_score_adj: -500`: при нехватке памяти ядро сначала завершает другие процессы.

Скрипт выкатки (`deploy-vps.sh` в сессии ассистента) перед сборкой проверяет, что свободно не меньше 12 ГБ диска и 1,5 ГБ памяти. Выкатку он считает успешной, только если запущен именно новый образ. После выкатки чистит кэш сборок и старые образы.
