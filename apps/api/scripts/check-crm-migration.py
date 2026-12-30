#!/usr/bin/env python3
"""
Tests the CRM organization-scoping migration against LEGACY data in a throwaway database.

The migration has to cope with rows written before organization scoping existed, including rows that
point at another user's company or contact. This script rebuilds that situation:
  1. applies every migration that comes before the scoping migration,
  2. inserts legacy data (clean rows, a user with no workspace, and cross-user references),
  3. applies the scoping migration and the migrations after it,
  4. checks nothing is lost silently and no row is left breaking the new rules.

Usage: DATABASE_URL=postgresql://admin:...@host:5432/anydb python3 scripts/check-crm-migration.py
The user in DATABASE_URL needs permission to create databases. The temporary database is dropped afterwards.
"""
import os
import subprocess
import sys
import uuid
from urllib.parse import urlsplit, urlunsplit

ADMIN_URL = os.environ.get('DATABASE_URL')
if not ADMIN_URL:
    sys.exit('DATABASE_URL is not set')
MIGRATIONS = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'prisma', 'migrations')
SCOPING = '20250222000000_crm_leads_organization_scoping'
db_name = 'crm_migration_check_' + uuid.uuid4().hex[:8]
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
    before = folders[: folders.index(SCOPING)]
    after = folders[folders.index(SCOPING) + 1 :]
    for folder in before:
        rc, out = psql(test_url, file=os.path.join(MIGRATIONS, folder, 'migration.sql'))
        if rc != 0:
            sys.exit(f'migration {folder} failed on an empty database: {out}')

    A, B, C = ('a0000000-0000-4000-8000-00000000000%d' % i for i in (1, 2, 3))
    rc, out = psql(test_url, f"""
      INSERT INTO users (id,email,name,role,plan_id) VALUES
        ('{A}','alice@legacy.test','Alice','USER','FREE'),
        ('{B}','bob@legacy.test',NULL,'USER','FREE'),
        ('{C}','carol@legacy.test','Carol','USER','FREE');
      -- Alice already has a workspace; Bob does not; Carol has no CRM data at all
      INSERT INTO organizations (id,name,slug,owner_id,personal_owner_id)
        VALUES ('b0000000-0000-4000-8000-00000000000a','Alice','alice','{A}','{A}');
      INSERT INTO memberships (organization_id,user_id,role,status) VALUES ('b0000000-0000-4000-8000-00000000000a','{A}','OWNER','ACTIVE');
      INSERT INTO crm_companies (id,user_id,name) VALUES
        ('c0000000-0000-4000-8000-0000000000a1','{A}','Acme'),
        ('c0000000-0000-4000-8000-0000000000b1','{B}','Bobco');
      INSERT INTO crm_contacts (id,user_id,company_id,name,email) VALUES
        ('d0000000-0000-4000-8000-0000000000a1','{A}','c0000000-0000-4000-8000-0000000000a1','Ann','ann@x.co'),
        ('d0000000-0000-4000-8000-0000000000a2','{A}','c0000000-0000-4000-8000-0000000000b1','Ann2 (company of Bob)','ann2@x.co'),
        ('d0000000-0000-4000-8000-0000000000b1','{B}',NULL,'Bea','bea@x.co');
      INSERT INTO crm_deals (id,user_id,contact_id,company_id,title) VALUES
        ('e0000000-0000-4000-8000-0000000000a1','{A}','d0000000-0000-4000-8000-0000000000a1','c0000000-0000-4000-8000-0000000000a1','Alice own deal'),
        ('e0000000-0000-4000-8000-0000000000a2','{A}','d0000000-0000-4000-8000-0000000000b1',NULL,'Alice deal on a contact of Bob'),
        ('e0000000-0000-4000-8000-0000000000a3','{A}','d0000000-0000-4000-8000-0000000000a1','c0000000-0000-4000-8000-0000000000b1','Alice deal with the company of Bob');
      INSERT INTO crm_activities (id,user_id,contact_id,content) VALUES
        ('f0000000-0000-4000-8000-0000000000a1','{A}','d0000000-0000-4000-8000-0000000000a1','Alice own note'),
        ('f0000000-0000-4000-8000-0000000000a2','{A}','d0000000-0000-4000-8000-0000000000b1','Alice note on a contact of Bob');
      INSERT INTO leads (user_id,name,email) VALUES ('{B}','Lee','lee@x.co');
    """)
    if rc != 0:
        sys.exit('could not seed legacy data: ' + out)

    rc, out = psql(test_url, file=os.path.join(MIGRATIONS, SCOPING, 'migration.sql'))
    check('the scoping migration applies to legacy data', rc == 0, out)
    for folder in after:
        rc, out = psql(test_url, file=os.path.join(MIGRATIONS, folder, 'migration.sql'))
        check(f'the later migration {folder} still applies', rc == 0, out)

    unscoped = scalar("""SELECT (SELECT count(*) FROM crm_companies WHERE organization_id IS NULL) + (SELECT count(*) FROM crm_contacts WHERE organization_id IS NULL)
      + (SELECT count(*) FROM crm_deals WHERE organization_id IS NULL) + (SELECT count(*) FROM crm_activities WHERE organization_id IS NULL) + (SELECT count(*) FROM leads WHERE organization_id IS NULL)""")
    check('no row is left without an organization', unscoped == '0', unscoped)
    check("Bob, who never had a workspace, got one and his data moved into it",
          scalar(f"SELECT count(*) FROM crm_contacts c JOIN organizations o ON o.id=c.organization_id WHERE c.name='Bea' AND o.personal_owner_id='{B}'") == '1'
          and scalar(f"SELECT count(*) FROM leads l JOIN organizations o ON o.id=l.organization_id WHERE o.personal_owner_id='{B}'") == '1')
    check('every workspace owner has an active OWNER membership', scalar("SELECT count(*) FROM organizations o WHERE o.personal_owner_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM memberships m WHERE m.organization_id=o.id AND m.user_id=o.owner_id AND m.role='OWNER' AND m.status='ACTIVE')") == '0')

    check('no contact is left pointing at another organization\'s company',
          scalar('SELECT count(*) FROM crm_contacts c JOIN crm_companies co ON co.id=c.company_id WHERE c.organization_id<>co.organization_id') == '0')
    check('no deal is left pointing at another organization\'s contact or company',
          scalar('SELECT count(*) FROM crm_deals d LEFT JOIN crm_contacts c ON c.id=d.contact_id LEFT JOIN crm_companies co ON co.id=d.company_id WHERE d.organization_id<>c.organization_id OR d.organization_id<>co.organization_id') == '0')
    check('no note is left on another organization\'s contact',
          scalar('SELECT count(*) FROM crm_activities a JOIN crm_contacts c ON c.id=a.contact_id WHERE a.organization_id<>c.organization_id') == '0')

    check("legitimate rows were kept untouched",
          scalar("SELECT count(*) FROM crm_deals WHERE title='Alice own deal' AND company_id IS NOT NULL") == '1'
          and scalar("SELECT count(*) FROM crm_activities WHERE content='Alice own note'") == '1'
          and scalar("SELECT count(*) FROM crm_contacts WHERE name='Ann' AND company_id IS NOT NULL") == '1')
    check('the contact whose company belonged to Bob was kept, only detached from that company',
          scalar("SELECT count(*) FROM crm_contacts WHERE name LIKE 'Ann2%' AND company_id IS NULL") == '1')
    check('the deal that used Bob\'s company was kept, only detached from it',
          scalar("SELECT count(*) FROM crm_deals WHERE title='Alice deal with the company of Bob' AND company_id IS NULL") == '1')
    check('the deal and the note filed on Bob\'s contact were removed from the live tables',
          scalar("SELECT count(*) FROM crm_deals WHERE title='Alice deal on a contact of Bob'") == '0'
          and scalar("SELECT count(*) FROM crm_activities WHERE content='Alice note on a contact of Bob'") == '0')

    quarantined = scalar("SELECT source_table || ':' || count(*) FROM crm_migration_quarantine GROUP BY source_table ORDER BY 1").splitlines()
    check('every affected row was preserved in the quarantine table before removal',
          quarantined == ['crm_activities:1', 'crm_contacts:1', 'crm_deals:2'], str(quarantined))
    check('the quarantine keeps the full original row', scalar("SELECT count(*) FROM crm_migration_quarantine WHERE row_data->>'content'='Alice note on a contact of Bob'") == '1')

    rc, out = psql(test_url, f"INSERT INTO crm_deals (user_id,organization_id,contact_id,title) VALUES ('{A}', (SELECT id FROM organizations WHERE personal_owner_id='{B}'), 'd0000000-0000-4000-8000-0000000000a1', 'x')")
    check('after migration the database rejects new cross-organization references', rc != 0 and 'another organization' in out, out)
finally:
    psql(ADMIN_URL, f'DROP DATABASE IF EXISTS {db_name}')

print(f'\n{len(failures)} failure(s).' if failures else '\nThe CRM scoping migration handles legacy data correctly.')
sys.exit(1 if failures else 0)
