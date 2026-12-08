#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

readonly remote=https://github.com/iskhakovzak/atlas.git
readonly catalog_baseline=e6d55e33e578624bf2ab5fe6f03f6f766b9d6a51
readonly root=/opt/atlas
readonly state=/var/lib/atlas-main-deploy
readonly compose_file=$root/compose.yml
readonly repository=$state/repository.git
readonly smoke=$(dirname -- "$0")/smoke-deployment.py
readonly public_base=https://atlasmarket.uz
readonly loopback_base=http://127.0.0.1:18792
readonly rollback_image=atlas-rollback:previous
readonly pending_image=atlas-rollback:pending

die() { echo "Atlas deploy: $*" >&2; exit 1; }
compose() { docker compose -p atlas -f "$1" "${@:2}"; }

swap_compose() {
    local temporary
    temporary=$(mktemp "$root/.compose-deploy.XXXXXXXX")
    cp -p -- "$1" "$temporary"
    mv -fT -- "$temporary" "$compose_file"
}

# After a successful release keep the running image, the rollback image and the one image before them. Older Atlas
# tags and dangling Atlas-labelled images go. The Docker build cache is shared with the other project and stays.
prune_atlas_images() {
    local id ref spare=
    while read -r id ref; do
        if [[ $id == "$candidate_id" || $id == "$previous_id" ]]; then continue; fi
        if [[ -z $spare ]]; then spare=$id; fi
        if [[ $id == "$spare" || $ref == *'<none>'* ]]; then continue; fi
        docker image rm "$ref" >/dev/null 2>&1 || true
    done < <(docker image ls --no-trunc --format '{{.ID}} {{.Repository}}:{{.Tag}}' atlas-web)
    docker image prune --force --filter "label=org.opencontainers.image.source=$remote" >/dev/null 2>&1 || true
}

wait_http() {
    local base=$1
    local attempt
    for ((attempt = 0; attempt < 30; attempt++)); do
        if curl -fsS --max-time 2 -H 'Host: atlasmarket.uz' "$base/api/auth/methods" >/dev/null 2>&1; then
            return 0
        fi
        sleep 1
    done
    return 1
}

[[ $# -eq 0 || ( $# -eq 1 && $1 == --retry ) ]] || die 'expected no arguments or --retry'
exec 9>"$root/.compose-update.lock"
if ! flock -n 9; then
    echo 'Atlas deployment lock is held. The timer will check again.'
    exit 0
fi

mkdir -p -- "$state"
if [[ ! -f $repository/HEAD ]]; then
    git init --bare --quiet "$repository"
fi
git --git-dir="$repository" fetch --quiet --no-tags --no-recurse-submodules "$remote" refs/heads/main
revision=$(git --git-dir="$repository" rev-parse --verify 'FETCH_HEAD^{commit}')
[[ $revision =~ ^[0-9a-f]{40}$ ]] || die 'invalid main revision'
git --git-dir="$repository" merge-base --is-ancestor "$catalog_baseline" "$revision" ||
    die "GitHub main does not contain the catalog release: $revision"

image=atlas-web:main-${revision:0:12}
previous_image=$(docker inspect --format '{{.Config.Image}}' atlas-web)
previous_revision=$(docker inspect --format '{{index .Config.Labels "org.opencontainers.image.revision"}}' atlas-web)
previous_id=$(docker inspect --format '{{.Image}}' atlas-web)
previous_container=$(docker inspect --format '{{.Id}}' atlas-web)
[[ $(compose "$compose_file" config --services) == web ]] || die 'unexpected Compose services'
[[ $(compose "$compose_file" config --images) == "$previous_image" ]] || die 'Compose image differs from atlas-web'
if [[ $previous_image == "$image" && $previous_revision == "$revision" ]]; then
    echo "Atlas already runs GitHub main $revision"
    exit 0
fi
if [[ $previous_revision =~ ^[0-9a-f]{40}$ ]]; then
    git --git-dir="$repository" merge-base --is-ancestor "$previous_revision" "$revision" ||
        die "GitHub main $revision does not descend from running revision $previous_revision"
fi

attempt_file=$state/failed-attempt
if [[ $# -eq 0 && -s $attempt_file ]]; then
    read -r failed_revision failed_time < "$attempt_file"
    if [[ $failed_revision == "$revision" && $failed_time =~ ^[0-9]+$ ]] && (( $(date +%s) - failed_time < 1800 )); then
        echo "Atlas retry for $revision is deferred after a failed attempt"
        exit 0
    fi
fi

df -Pk "$root" "$state" | awk 'NR > 1 && $4 < 12 * 1024 * 1024 { exit 1 }' || die 'less than 12 GiB of disk space'
check_memory() {
    awk '/^MemAvailable:/ { exit !($2 >= 5 * 1024 * 1024) }' /proc/meminfo ||
        die 'less than 5 GiB of available memory for candidate validation'
}
check_memory

stage=$(mktemp -d "$state/build.XXXXXXXX")
canary=
switched=0
finish() {
    local result=$?
    trap - EXIT
    trap '' INT TERM
    set +e
    if (( result != 0 )); then
        printf '%s %s\n' "$revision" "$(date +%s)" > "$attempt_file"
        if (( switched )); then
            echo "Atlas health check failed. Restoring $previous_image." >&2
            if [[ $(docker image inspect --format '{{.Id}}' "$pending_image") == "$previous_id" ]] &&
                docker image tag "$previous_id" "$previous_image" &&
                swap_compose "$stage/previous.yml" &&
                compose "$compose_file" up -d --no-deps --pull never web &&
                [[ $(docker inspect --format '{{.Image}}' atlas-web) == "$previous_id" ]] &&
                wait_http "$loopback_base"; then
                echo "Atlas restored $previous_image."
            else
                echo "Atlas automatic rollback failed. Previous Compose file: $stage/previous.yml" >&2
                result=2
            fi
        fi
    fi
    if [[ -n $canary ]]; then docker stop --time 5 "$canary" >/dev/null; fi
    if (( result != 2 )); then rm -rf -- "$stage"; fi
    exit "$result"
}
trap finish EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

cp -p -- "$compose_file" "$stage/previous.yml"
mkdir -- "$stage/source"
git --git-dir="$repository" archive "$revision" | tar -xf - -C "$stage/source"
echo "Building Atlas from GitHub main $revision"
docker build --label "org.opencontainers.image.revision=$revision" \
    --label "org.opencontainers.image.source=$remote" \
    --file "$stage/source/deploy/vps/Dockerfile" --tag "$image" "$stage/source"
candidate_id=$(docker image inspect --format '{{.Id}}' "$image")
[[ $(docker image inspect --format '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$image") == "$revision" ]] ||
    die 'candidate image has the wrong revision'

check_memory
echo "Testing Atlas candidate $revision"
docker run --rm --network none --cpus 2 --memory 4g --pids-limit 256 --ulimit core=0 \
    --env NODE_ENV=test --env NODE_OPTIONS=--max-old-space-size=3072 \
    --env ATLAS_ENV_FILE= --env ATLAS_IMPORT_MONITOR=off "$image" \
    sh -ec 'npm run lint && ./node_modules/.bin/tsc --noEmit --incremental false && node --experimental-strip-types --test --test-concurrency=2 --test-reporter=dot tests/*.test.mjs'
canary_name=atlas-main-canary-${revision:0:12}-$$
canary=$(docker run --detach --rm --name "$canary_name" --cpus 1.5 --memory 1200m --pids-limit 160 \
    --publish 127.0.0.1::3000 --tmpfs /atlas-data:rw,nosuid,uid=1000,gid=1000,mode=0750,size=128m \
    --env ATLAS_ENV_FILE= --env ATLAS_IMPORT_MONITOR=off --env VINEXT_TRUST_PROXY=1 "$image")
canary_base=http://$(docker port "$canary" 3000/tcp)
wait_http "$canary_base" || die 'candidate HTTP server did not start'
python3 "$smoke" "$canary_base"
docker stop --time 5 "$canary" >/dev/null
canary=

# Source migrations already applied by the old image must be byte-identical. A new migration gets a backup.
migration_hashes='cd drizzle && find . -maxdepth 1 -type f -name "[0-9]*.sql" -exec sha256sum {} + | LC_ALL=C sort'
docker exec atlas-web sh -ec "$migration_hashes" > "$stage/old-migrations"
(cd "$stage/source" && sh -ec "$migration_hashes") > "$stage/new-migrations"
[[ -s $stage/old-migrations && -s $stage/new-migrations ]] || die 'could not compare SQL migrations'
if ! cmp -s "$stage/old-migrations" "$stage/new-migrations"; then
    [[ -z $(LC_ALL=C comm -23 "$stage/old-migrations" "$stage/new-migrations") ]] ||
        die 'candidate changes or removes an existing SQL migration'
    echo 'Creating a verified Atlas backup before new SQL migrations'
    systemctl start atlas-backup.service
fi

python3 - "$stage/previous.yml" "$stage/next.yml" "$previous_image" "$image" <<'PY'
from pathlib import Path
import re
import sys

before, after, old, new = sys.argv[1:]
original = Path(before).read_text(encoding="utf-8")
pattern = rf"(?m)^([ \t]+image:[ \t]*){re.escape(old)}([ \t]*)$"
candidate, count = re.subn(pattern, lambda match: match[1] + new + match[2], original)
if count != 1:
    raise SystemExit("Expected exactly one Atlas image line")
Path(after).write_text(candidate, encoding="utf-8")
PY
# Validate using the production Compose directory, including any relative paths.
[[ $(docker compose --project-directory "$root" -p atlas -f "$stage/next.yml" config --images) == "$image" ]] ||
    die 'candidate Compose resolves to the wrong image'
remote_head=$(git ls-remote --exit-code "$remote" refs/heads/main)
if [[ ${remote_head%%$'\t'*} != "$revision" ]]; then
    echo "GitHub main advanced while $revision was building. Skipping promotion."
    exit 0
fi
cmp -s "$stage/previous.yml" "$compose_file" || die 'Compose changed while building'
[[ $(docker inspect --format '{{.Id}}' atlas-web) == "$previous_container" ]] ||
    die 'atlas-web changed while building'

docker image tag "$previous_id" "$pending_image"
echo "Promoting Atlas $revision"
switched=1
swap_compose "$stage/next.yml"
compose "$compose_file" up -d --no-deps --pull never web
[[ $(docker inspect --format '{{.Image}}' atlas-web) == "$candidate_id" ]] || die 'running image differs from candidate'
wait_http "$loopback_base" || die 'production Atlas did not start'
python3 "$smoke" "$loopback_base"
if ! python3 "$smoke" "$public_base"; then
    sleep 3
    python3 "$smoke" "$public_base"
fi
cp -p -- "$stage/previous.yml" "$state/previous-compose.yml"
docker image tag "$previous_id" "$rollback_image"
printf '%s\n' "$revision" > "$state/deployed-revision"
switched=0
rm -f -- "$attempt_file"
prune_atlas_images
echo "Atlas deployed GitHub main $revision"
