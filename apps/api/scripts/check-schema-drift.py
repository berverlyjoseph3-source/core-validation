#!/usr/bin/env python3
"""
Checks that the migrated database matches prisma/schema.prisma.

For every model it verifies that
  - the table and each column exist,
  - enum columns use the right Postgres enum type,
  - every @unique / @@unique has a matching unique index.

Extra things in the database (foreign keys, CHECK constraints, partial indexes that the schema
file cannot express) are allowed. Run after `prisma migrate deploy`:
    DATABASE_URL=postgresql://... python3 scripts/check-schema-drift.py
"""
import os
import re
import subprocess
import sys
from collections import defaultdict

DATABASE_URL = os.environ.get('DATABASE_URL')
if not DATABASE_URL:
    sys.exit('DATABASE_URL is not set')
SCHEMA = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'prisma', 'schema.prisma')


def query(sql):
    result = subprocess.run(['psql', DATABASE_URL, '-At', '-F', '|', '-v', 'ON_ERROR_STOP=1'], input=sql, capture_output=True, text=True)
    if result.returncode != 0:
        sys.exit('psql failed: ' + result.stderr.strip())
    return [line.split('|') for line in result.stdout.splitlines() if line]


schema = open(SCHEMA, encoding='utf8').read()
enums = set(re.findall(r'^enum (\w+) \{', schema, re.M))
models = set(re.findall(r'^model (\w+) \{', schema, re.M))
scalars = {'String', 'Int', 'BigInt', 'Float', 'Decimal', 'Boolean', 'DateTime', 'Json', 'Bytes'}

columns = defaultdict(dict)  # table -> column -> udt_name
for table, column, udt in query("select table_name, column_name, udt_name from information_schema.columns where table_schema='public'"):
    columns[table][column] = udt

unique_sets = defaultdict(set)  # table -> {frozenset(columns)}
for table, cols in query(
    """select t.relname, string_agg(a.attname, ',' order by a.attname)
       from pg_index i join pg_class t on t.oid = i.indrelid join pg_namespace n on n.oid = t.relnamespace
       join pg_attribute a on a.attrelid = t.oid and a.attnum = any(i.indkey)
       where i.indisunique and n.nspname = 'public' group by t.relname, i.indexrelid"""
):
    unique_sets[table].add(frozenset(cols.split(',')))

problems = []
for match in re.finditer(r'^model (\w+) \{(.*?)^\}', schema, re.S | re.M):
    body = match.group(2)
    mapped = re.search(r'@@map\("([^"]+)"\)', body)
    table = mapped.group(1) if mapped else match.group(1)
    if table not in columns:
        problems.append(f'table {table} is missing')
        continue
    column_of = {}
    for line in body.splitlines():
        field = re.match(r'\s*(\w+)\s+(\w+)(\?|\[\])?\s*(.*)', line)
        if not field or line.strip().startswith(('@@', '//')):
            continue
        name, kind, array, rest = field.groups()
        if kind in models or array == '[]' or (kind not in scalars and kind not in enums):
            continue
        mapped_column = re.search(r'@map\("([^"]+)"\)', rest)
        column = mapped_column.group(1) if mapped_column else name
        column_of[name] = column
        if column not in columns[table]:
            problems.append(f'{table}.{column} is missing')
        elif kind in enums and columns[table][column] != kind:
            problems.append(f'{table}.{column} should be enum "{kind}" but is "{columns[table][column]}"')
        if re.search(r'@unique\b', rest) and frozenset([column]) not in unique_sets[table] and not re.search(r'@id\b', rest):
            problems.append(f'{table}.{column} has @unique in the schema but no unique index')
    for fields in re.findall(r'@@unique\(\[([^\]]+)\]', body):
        cols = frozenset(column_of.get(f.strip(), f.strip()) for f in fields.split(','))
        if cols not in unique_sets[table]:
            problems.append(f'{table} has @@unique([{fields}]) in the schema but no matching unique index')

for problem in problems:
    print('DRIFT', problem)
print(f'Checked {len(models)} models against the database: {len(problems)} difference(s).')
sys.exit(1 if problems else 0)
