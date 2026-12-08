# Atlas merchant egress proxy

The Site Worker keeps the importer/parser and all existing URL, redirect, price and variant checks. When `ATLAS_IMPORT_PROXY_URL` and `ATLAS_IMPORT_PROXY_SECRET` are present, only its signed, allowlisted public merchant requests use this VM's New York egress. User-facing API/auth/D1 traffic stays on the Site.

The current bootstrap name is `85-9-196-196.sslip.io`, which resolves to the VM's assigned IP without a user-owned DNS zone. It is a third-party dynamic-DNS dependency, not an Atlas-owned domain. Replace it with an owner-controlled hostname when DNS access is available.

## Server layout

- `/opt/atlas-import-proxy/importer-proxy-server.mjs`, `merchant-engines.mjs`, `package.json`/`package-lock.json` (+ `node_modules` from `npm ci --omit=dev`) and `supported-store-hosts.json`: root-owned source/config; the service runs read-only as `atlas-import-proxy`.
- `/etc/atlas/importer-proxy.env`: root-owned mode `0600`; contains the proxy HMAC secret.
- `/etc/caddy/Caddyfile`: Caddy terminates HTTPS and forwards only `/v1/fetch` to loopback port 8787.
- Systemd `atlas-import-proxy.service`: bounded, HMAC-authenticated, allowlisted HTTPS GETs and the fixed anonymous Amazon US delivery-location POST only.

Do not log target URLs, cookies, request bodies, response bodies, customer identity, or secrets. Keep UFW limited to SSH, HTTP-01/HTTPS ingress (80/443), and loopback for the Node service. The HTTPS certificate is automatically managed by Caddy; the public CA's current certificate policy may change.

## Движки загрузки страниц (9 октября 2026)

Прокси умеет два движка: `fetch` (встроенный клиент Node) и `impersonate` — тот же запрос с TLS/HTTP2-отпечатком Chrome через пакет `impit` (Apify, Rust). Код — `merchant-engines.mjs`. Worker присылает `engine: "auto"`: прокси сначала пробует движок, который последним прошёл для этого хоста (память процесса, 6 ч), и переходит к следующему, только если ответ — стена (401/403/407/418/429, редирект на `/blocked|captcha|challenge`, страница Akamai/PerimeterX/Cloudflare/DataDome/CAPTCHA). Эскалируют только анонимные GET; запросы с cookie и POST Amazon остаются на `fetch`. Запрос без поля `engine` (старый Worker) идёт как раньше через `fetch`. CAPTCHA никто не решает: такая страница уходит в ручной ввод. С 10.10.2026 маркеры PerimeterX (`_pxhd`, `window._pxUuid`, `PerimeterX`) — стена только на странице меньше 60 КБ (`px-captcha` — всегда): настоящие страницы Walmart несут конфиг PX и иначе уходили бы в `browser`.

Ответ прокси содержит `engine` и `attempts` (например `fetch:403:http-403 impersonate:200`); Worker пишет их в `[import-fallback]` и показывает оператору в тексте ошибки импорта. Журнал прокси (`journalctl -u atlas-import-proxy`) — одна JSON-строка на запрос: только хост, попытки и время, без URL, cookie и тел.

Выкатка на VM (только с разрешения владельца):

```sh
# с рабочей машины: importer-proxy-server.mjs, merchant-engines.mjs, package.json, package-lock.json → /opt/atlas-import-proxy/
cd /opt/atlas-import-proxy && sudo npm ci --omit=dev
sudo systemctl restart atlas-import-proxy && journalctl -u atlas-import-proxy -n 5 --no-pager   # ждём "engines: fetch, impersonate"
```

Без `node_modules/impit` сервер стартует с одним `fetch` и пишет `engines: fetch`; `auto` тогда равен старому поведению. Unit-файл менять не нужно: `impit` — нативный модуль внутри каталога сервиса, он не пишет на диск и не открывает портов.

Проверка с рабочей машины без VM: `node --experimental-strip-types scripts/check-merchant-imports.mjs --engines <URL...>` гоняет ту же лестницу локально (адрес этой машины, не Нью-Йорк).

## Браузерный движок (10 октября 2026, только ташкентский шлюз)

`browser-engine.mjs` — третий движок лестницы `auto` после `fetch` и `impersonate`: страница открывается в установленном Chrome (обычное окно за пределами экрана, отдельный профиль, DevTools на 127.0.0.1), одна вкладка на запрос, картинки и шрифты не грузятся, CAPTCHA не решается. Включается только переменными окружения процесса шлюза:

- `ATLAS_BROWSER_EXECUTABLE` — путь к chrome.exe (без неё движка нет);
- `ATLAS_BROWSER_PROFILE` — отдельная папка профиля (обязательна, не профиль владельца);
- `ATLAS_BROWSER_PORT` — порт DevTools, по умолчанию 9339.

Стартовая строка тогда `engines: fetch, impersonate, browser`. Worker даёт шлюзу 9 с на магазины из `browserStoreRoots` (`lib/importer/stores.ts`). На US VPS движок не включается: Chrome без экрана и IP дата-центра блокируются; запуск там (Xvfb) — только по решению владельца. Выкатка на шлюз с 8 декабря 2026 года автоматическая, см. раздел «Автообновление шлюза» ниже. Ручной способ: скопировать `importer-proxy-server.mjs`, `merchant-engines.mjs`, `browser-engine.mjs` и свежие `supported-store-hosts.json` и `importer-engine-hints.json` в папку рантайма шлюза и перезапустить дочерний процесс.

## Автообновление шлюза (8 декабря 2026)

Раньше после каждого слияния, которое меняло `deploy/upcloud/*.mjs` или список магазинов, файлы шлюза на ПК копировали вручную. В ноябре сайт и шлюз дважды расходились (проверка заглушки amazon.de, разрешение `api.hm.com`). Теперь это делает `deploy/upcloud/gateway-autoupdate.mjs`. Скрипт работает на Node без npm-зависимостей, его запускает задача Windows `Atlas Gateway Auto-Update` каждые 10 минут от пользователя WS без окна.

**Где лежит.** Установленная копия скрипта, `run-hidden.vbs`, журнал `atlas-gateway-autoupdate.log` (до 256 КБ, одна строка на запуск), `state.json` и `backups/<время>-<коммит>/` (10 последних) находятся в `C:\Users\WS\.codex\runtime\atlas-gateway-autoupdate\`. Собственный клон GitHub main без содержимого старых файлов (`--filter=blob:none`) лежит в `C:\Users\WS\.codex\runtime\atlas-gateway-src\`. Скрипт делает в нём только `git fetch` и `reset --hard`. Временная папка кандидата `.autoupdate-candidate` создаётся внутри папки шлюза, чтобы `impit` находился так же, как у работающего процесса, и удаляется в конце запуска.

**Когда обновляет.** Сайт отдаёт публичный `GET https://atlasmarket.uz/api/revision` → `{"revision":"<40 hex>"}`, это коммит сборки. `deploy/vps/deploy-main.sh` собирает образ из `git archive`, а `.gitattributes` (`export-subst`) подставляет хеш в `lib/build-revision.ts`. Шлюз берёт ровно тот коммит, который работает на сайте:
- сайт на main — берётся main;
- сайт отстаёт, потому что сборка ещё идёт или упала, — берётся коммит сайта, шлюз не опережает сайт;
- сайт на коммите, которого нет в main, — ожидание;
- сайт не отвечает — ожидание.

Пока сборка без маркера (до выкладки этой ветки: 404 или `revision:null`), main берётся через 15 минут после его коммита. Таймер VPS проверяет main каждые 3 минуты, сборка с тестами обычно укладывается в это время. Ожидание по маркеру точнее фиксированной задержки, поэтому задержка осталась только запасным вариантом.

**Что проверяется до замены.**
- `node --check` трёх `.mjs`.
- JSON списков: хосты — непустой список без повторов. Список не может стать короче больше чем на 20 % без `--allow-host-shrink`. Подсказки — только `impersonate`/`browser` для хостов из списка.
- Договор входа, на который опираются `supervisor.mjs` и проверка здоровья: экспорт `createImporterProxyServer`, переменные `ATLAS_IMPORT_PROXY_SECRET`/`ATLAS_IMPORT_PROXY_PORT`, строка `atlas importer proxy ready`.
- Пробный запуск кандидата в отдельном процессе на случайном порту 127.0.0.1 со случайным секретом.

Списки строятся `scripts/export-importer-hosts.mjs` прямо из клона. `lib/importer/stores.ts` не импортирует ничего другого, поэтому `node_modules` не нужен.

**Замена и проверка здоровья.**
1. Изменённые файлы копируются в `backups/`.
2. Каждый файл заменяется переименованием в своей папке.
3. Останавливается только дочерний `importer-proxy-server.mjs` живого `supervisor.mjs`. Процесс определяется по PID из `supervisor.pid`, родителю и командной строке, и это перепроверяется непосредственно перед остановкой. Через 5 секунд супервизор запускает процесс заново.
4. Обновление считается успешным, если за 90 секунд выполнены все условия:
   - работает новый PID;
   - порт 8789 слушает именно этот дочерний процесс;
   - после перезапуска в `runtime.log` появилась строка `ready` без потери движков (было `fetch, impersonate, browser` — должно остаться столько же);
   - локальные пробы дают `GET /` → 404, неподписанный POST → 401, а подписанный `gateway-secret` запрос к хосту вне списка → 400 `invalid_target_or_headers`. Магазины при этом не запрашиваются, а секрет только читается и нигде не выводится;
   - через 5 секунд тот же процесс снова проходит все проверки.

Если файлы отличаются только концами строк, они заменяются без перезапуска. **Откат автоматический.** Если проверка не прошла, файлы из резервной копии возвращаются на место, новый процесс останавливается, и скрипт ждёт здорового процесса на старых файлах. В журнале появляется `result=rolled-back health=<причина>` (код 1). Тот же набор файлов не пробуется 3 часа. Код 2 и `ROLLBACK-FAILED` означают, что откат тоже не поднял шлюз: нужен человек (см. ручной откат ниже).

**Процесс-сирота на порту.** 8 декабря 2026 года прежний `importer-proxy-server.mjs` без живого супервизора держал 8789, а дочерний процесс супервизора падал на EADDRINUSE 368 раз подряд. Журнал на 1 МБ обнулялся снова и снова, и обновлённые файлы не работали. Теперь:
- `importer-proxy-server.mjs` при занятом порту пишет одну строку `atlas importer proxy port 8789 in use` и выходит с кодом 98, а при другой ошибке прослушивания выходит с кодом 1;
- каждый настоящий запуск автообновления сначала смотрит владельца 127.0.0.1:8789 (`Get-NetTCPConnection`). Если это node с `importer-proxy-server.mjs` шлюза (относительный путь, как запускает супервизор, или абсолютный в папке шлюза) и он не дочерний процесс живого супервизора, сироту останавливают и ждут, пока порт займёт дочерний процесс супервизора (`orphan=<pid>:stopped` в журнале);
- чужой процесс на порту не трогается (`port=other-<pid>`). Без живого супервизора сирота тоже не трогается: заменить его некому.

**npm.** Если в `deploy/upcloud/package.json` изменились `dependencies`, обновление пропускается со строкой `blocked:needs manual npm install (...)` (код 1). Порядок ручного обновления:
1. Отключить задачу.
2. Скопировать `package.json` и `package-lock.json` из репозитория в папку шлюза.
3. Выполнить там `npm.cmd ci --omit=dev`.
4. Включить задачу.
Следующий запуск заменит файлы.

**Команды** (PowerShell, из корня репозитория или установленной копии):

```powershell
node deploy/upcloud/gateway-autoupdate.mjs --dry-run              # что изменится; без замены и перезапуска
node deploy/upcloud/gateway-autoupdate.mjs                        # один настоящий запуск
node deploy/upcloud/gateway-autoupdate.mjs --allow-host-shrink    # разрешить сокращение списка больше чем на 20 %
node deploy/upcloud/gateway-autoupdate.mjs --install              # установить/обновить копию и задачу (после правок скрипта)
Get-Content C:\Users\WS\.codex\runtime\atlas-gateway-autoupdate\atlas-gateway-autoupdate.log -Tail 20
Disable-ScheduledTask -TaskName 'Atlas Gateway Auto-Update'       # приостановить
Enable-ScheduledTask  -TaskName 'Atlas Gateway Auto-Update'       # возобновить
node deploy/upcloud/gateway-autoupdate.mjs --uninstall            # удалить задачу и копию скрипта; журнал, резервные копии и клон остаются
```

Установленная копия сама себя не обновляет. После изменения `gateway-autoupdate.mjs` в main нужно повторить `--install`.

**Ручной откат.**
1. Отключить задачу, иначе через 10 минут она снова поставит файлы сайта.
2. Скопировать файлы из нужной папки `backups\<время>-<коммит>\` в `C:\Users\WS\.codex\runtime\atlas-tashkent-proxy\`. В `manifest.json` перечислены файлы этой копии.
3. Остановить дочерний `importer-proxy-server.mjs` (`Get-CimInstance Win32_Process -Filter "ParentProcessId=<PID из supervisor.pid>"`, затем `Stop-Process`). Через 5 секунд супервизор запустит его на старых файлах.

Старые ручные копии `*.bak-*` в папке шлюза скрипт не трогает.

**Не меняется никогда:** `gateway-secret`, `chrome-profile`, `known_hosts`, `tunnel-key*`, `supervisor.mjs`, `package*.json`, `node_modules`, служба и файлы cloudflared.

**Предложение для `supervisor.mjs`, не внедрено:** живой супервизор по договорённости не правился.
- Перезапуск с нарастающей паузой (5 → 10 → 20 → 60 с, сброс после минуты нормальной работы) вместо постоянных 5 с.
- Обрезка `runtime.log` до последней половины вместо полного обнуления, чтобы цикл падений не стирал историю.
- Не оставлять сирот. На Windows дочерний процесс не завершается вместе с родителем. Если супервизор закончился без своего обработчика `SIGTERM` (падение, «Диспетчер задач», завершение сеанса), дочерний процесс продолжает держать порт. `stop.ps1` останавливает дочерние процессы сам. Варианты: супервизор при старте останавливает найденного по порту сироту; либо дочерний процесс сам выходит, когда `process.ppid` больше не жив. Для второго варианта нужна переменная, которую задаёт только супервизор ПК: на VPS родитель другой.

## Key rotation and rollout

Generate a fresh random 32-byte hexadecimal secret on the VM. Replace the root-only server environment file and the Site secret `ATLAS_IMPORT_PROXY_SECRET` with the same value, set non-secret `ATLAS_IMPORT_PROXY_URL=https://85-9-196-196.sslip.io/v1/fetch`, then restart the service and deploy the Site version. Never put the value in this repository, a command argument, shell history, or logs.

Refresh `supported-store-hosts.json` from the checked-in source with `node --experimental-strip-types scripts/export-importer-hosts.mjs <output-path>` whenever the merchant allowlist changes. The server rejects hosts absent from this exact snapshot even when a signed client asks for them.

The optional second argument writes `importer-engine-hints.json` (host → first engine, `impersonate` or `browser`): `node --experimental-strip-types scripts/export-importer-hosts.mjs supported-store-hosts.json importer-engine-hints.json`. Put it next to `importer-proxy-server.mjs`; the planner starts known hard stores on that engine after a restart instead of spending a turn on a known wall. Hints for an engine the proxy lacks (browser on the VPS) are ignored; without the file every host starts on fetch.

## Catalog scheduler operations

The independent hourly refresh caller uses `/opt/atlas-catalog-refresh` and `/etc/atlas/catalog-refresh.env`; the latter is root-owned and contains the existing Site refresh HMAC secret. The VM timer calls only the protected Site endpoint, which performs the bounded D1 work and merchant requests through the proxy.

```sh
systemctl list-timers atlas-catalog-refresh.timer --no-pager
systemctl start --wait atlas-catalog-refresh.service
journalctl -u atlas-catalog-refresh.service -n 40 --no-pager
```

Catalog failures are stored as conservative source-check results with exponential retry and are also visible in the local systemd journal. No external alert is configured yet. A successful HTTP response with some failed merchants is a partial batch, not proof that all catalog cards are fresh.
