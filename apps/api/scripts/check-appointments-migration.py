#!/usr/bin/env python3
"""Tests the Appointments organization-scoping migration against legacy data in a throwaway database."""
import os
import subprocess
import sys
import uuid
from urllib.parse import urlsplit, urlunsplit

ADMIN_URL = os.environ.get('DATABASE_URL')
if not ADMIN_URL:
    sys.exit('DATABASE_URL is not set')
MIGRATIONS = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'prisma', 'migrations')
SCOPING = '20250227000000_appointments_organization_scoping'
db_name = 'appointments_migration_check_' + uuid.uuid4().hex[:8]
parts = urlsplit(ADMIN_URL)
test_url = urlunsplit(parts._replace(path='/' + db_name))
failures = []


def psql(url, sql=None, file=None, tuples=False):
    args = ['psql', url, '-v', 'ON_ERROR_STOP=1', '-q']
    if tuples:
        args += ['-At', '-F', '|']
    args += ['-f', file] if file else []
    result = subprocess.run(args, input=sql, capture_output=True, text=True)
    return result.returncode, (result.stdout + result.stderr).strip()


def check(name, ok, detail=''):
    print(('PASS  ' if ok else 'FAIL  ') + name + ('' if ok else '  -> ' + detail))
    if not ok:
        failures.append(name)


def scalar(sql):
    rc, out = psql(test_url, sql, tuples=True)
    return out if rc == 0 else 'ERROR: ' + out


rc, out = psql(ADMIN_URL, f'CREATE DATABASE {db_name}')
if rc != 0:
    sys.exit('cannot create the temporary database: ' + out)
try:
    folders = sorted(d for d in os.listdir(MIGRATIONS) if os.path.isdir(os.path.join(MIGRATIONS, d)))
    for folder in folders[: folders.index(SCOPING)]:
        rc, out = psql(test_url, file=os.path.join(MIGRATIONS, folder, 'migration.sql'))
        if rc != 0:
            sys.exit(f'migration {folder} failed on an empty database: {out}')

    user = 'a0000000-0000-4000-8000-000000000001'
    other = 'a0000000-0000-4000-8000-000000000002'
    org = 'b0000000-0000-4000-8000-000000000002'
    contact = 'c0000000-0000-4000-8000-000000000001'
    rc, out = psql(test_url, f"""
      INSERT INTO users (id,email,name,role,plan_id) VALUES ('{user}','old@legacy.test',NULL,'USER','FREE'), ('{other}','x@legacy.test','X','USER','FREE');
      INSERT INTO organizations (id,name,slug,owner_id,personal_owner_id) VALUES ('{org}','X','x-org','{other}','{other}');
      INSERT INTO crm_contacts (id,user_id,organization_id,name,email) VALUES ('{contact}','{other}','{org}','C','c@x.test');
      INSERT INTO appointments (user_id,contact_id,title,start_time,end_time) VALUES
        ('{user}','{contact}','foreign link','2030-01-01 09:00','2030-01-01 10:00'),
        ('{user}',NULL,'backwards','2030-01-02 09:00','2030-01-02 08:00');
    """)
    if rc != 0:
        sys.exit('could not seed legacy data: ' + out)

    for folder in folders[folders.index(SCOPING) :]:
        rc, out = psql(test_url, file=os.path.join(MIGRATIONS, folder, 'migration.sql'))
        check(f'{folder} applies to legacy data', rc == 0, out)

    moved = scalar(f"SELECT count(*) FROM appointments a JOIN organizations o ON o.id=a.organization_id WHERE o.personal_owner_id='{user}'")
    check('both appointments moved into the new personal workspace', moved == '2', moved)
    check('the link to a foreign contact was removed', scalar("SELECT count(*) FROM appointments WHERE contact_id IS NOT NULL") == '0')
    check('the backwards appointment now lasts one hour', scalar("SELECT count(*) FROM appointments WHERE title='backwards' AND end_time = start_time + INTERVAL '1 hour'") == '1')
    check('both original rows are kept for review', scalar("SELECT count(*) FROM crm_migration_quarantine WHERE source_table='appointments'") == '2')
finally:
    psql(ADMIN_URL, f'DROP DATABASE IF EXISTS {db_name}')

print(f'\n{len(failures)} failure(s).' if failures else '\nThe Appointments migration handles legacy data correctly.')
sys.exit(1 if failures else 0)
