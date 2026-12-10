"""Host-local Atlas recovery copy. Does not print customer records or secrets."""
from pathlib import Path
from datetime import datetime, timezone
import json
import os
import shutil
import sqlite3
import tarfile
import tempfile
import time

os.umask(0o077)
root = Path('/opt/atlas')
backups = root / 'backups'
backups.mkdir(mode=0o700, exist_ok=True)
with tempfile.TemporaryDirectory(prefix='snapshot-', dir=backups) as temporary:
    stage = Path(temporary)
    with sqlite3.connect(f'file:{root / "data/atlas.sqlite"}?mode=ro', uri=True) as source:
        with sqlite3.connect(stage / 'atlas.sqlite') as target:
            source.backup(target)
            if target.execute('PRAGMA integrity_check').fetchone()[0] != 'ok':
                raise RuntimeError('Atlas backup integrity check failed')
    archive = backups / ('atlas-' + datetime.now(timezone.utc).strftime('%Y%m%d-%H%M%S') + '.tar.gz')
    pending = archive.with_suffix('.pending')
    with tarfile.open(pending, 'w:gz') as output:
        output.add(stage / 'atlas.sqlite', arcname='data/atlas.sqlite')
        output.add(root / 'data/objects', arcname='data/objects')
        output.add(root / 'config/environment.json', arcname='config/environment.json')
    shutil.move(pending, archive)
    for old in backups.glob('atlas-*.tar.gz'):
        if old.stat().st_mtime < time.time() - 7 * 86400:
            old.unlink()


def record_mark(key, payload):
    """The time and size of this copy for the admin's system tab (market_settings). Best effort: a failure never fails
    the backup. Skipped while the app is down, so no root-owned WAL file is created for the app's database."""
    database = root / 'data/atlas.sqlite'
    if not Path(str(database) + '-wal').exists():
        return
    try:
        with sqlite3.connect(database, timeout=30) as db:
            db.execute('PRAGMA busy_timeout=30000')
            db.execute('INSERT INTO market_settings (key,value,updated_at,updated_by) VALUES (?,?,?,?) '
                       'ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at,updated_by=excluded.updated_by',
                       (key, json.dumps(payload), int(time.time() * 1000), 'system:backup'))
    except sqlite3.Error as error:
        print('Atlas backup mark not recorded:', error)


record_mark('backup:server', {'at': int(time.time() * 1000), 'bytes': archive.stat().st_size, 'name': archive.name})
print('Atlas local backup complete; SQLite integrity verified')
