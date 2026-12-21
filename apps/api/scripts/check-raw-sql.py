#!/usr/bin/env python3
"""
Checks every raw SQL query in src/ against the migrated database.

Prisma's native engine sends template parameters to Postgres as typed values
(strings as text), so a query like `WHERE user_id = ${id}` fails on a uuid column
unless the parameter is cast (`${id}::uuid`). Type-checking cannot see this and
local runs with a different driver hide it, so this script asks Postgres to plan
each query with text parameters and reports the ones it rejects.

Usage (after `prisma migrate deploy`):
    DATABASE_URL=postgresql://... python3 scripts/check-raw-sql.py
"""
import os
import re
import subprocess
import sys

SRC = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'src')
DATABASE_URL = os.environ.get('DATABASE_URL')
if not DATABASE_URL:
    sys.exit('DATABASE_URL is not set')


def plan(sql):
    """Returns Postgres's error text if the statement cannot be planned, else ''."""
    result = subprocess.run(
        ['psql', DATABASE_URL, '-v', 'ON_ERROR_STOP=1', '-q', '-At'],
        input=sql, capture_output=True, text=True,
    )
    return '' if result.returncode == 0 else result.stderr.strip()


def find_templates(text):
    """Yields (line number, body) for each $queryRaw / $executeRaw template literal."""
    for match in re.finditer(r'\$(?:queryRaw|executeRaw)(?:<[^`]*?>)?\s*`', text):
        start, depth, i = match.end(), 0, match.end()
        while i < len(text):
            if text[i:i + 2] == '${':
                depth += 1
                i += 2
                continue
            if text[i] == '}' and depth:
                depth -= 1
            elif text[i] == '`' and depth == 0:
                break
            i += 1
        yield text.count('\n', 0, match.start()) + 1, text[start:i]


def split_parameters(body):
    """Splits a template body into its SQL pieces and the ${...} expressions between them."""
    pieces, expressions, current, i = [], [], '', 0
    while i < len(body):
        if body[i:i + 2] == '${':
            depth, j = 1, i + 2
            while j < len(body) and depth:
                depth += (body[j] == '{') - (body[j] == '}')
                j += 1
            expressions.append(body[i + 2:j - 1])
            pieces.append(current)
            current, i = '', j
        else:
            current += body[i]
            i += 1
    pieces.append(current)
    return pieces, expressions


def guess_type(expression):
    """Dates, numbers and booleans are sent with their own types; everything else is text."""
    if re.search(r'date|At\b|expires|since|cutoff|threshold|time|ago', expression, re.I):
        return 'timestamptz'
    if re.search(r'count|limit|offset|rotation|days|hours|minutes|max|ttl|score|length|size', expression, re.I):
        return 'int8'
    if re.search(r'\bis[A-Z]|true|false|revoked|trusted|active', expression):
        return 'bool'
    return 'text'


checked, failed = 0, 0
for root, _, files in os.walk(SRC):
    for name in sorted(files):
        if not name.endswith('.ts'):
            continue
        path = os.path.join(root, name)
        with open(path, encoding='utf8') as handle:
            source = handle.read()
        for line, body in find_templates(source):
            pieces, expressions = split_parameters(body)
            if any('`' in e or 'Prisma.' in e for e in expressions):
                continue  # dynamically built SQL cannot be planned statically
            sql = ''.join(pieces[i] + ('$%d' % (i + 1) if i < len(expressions) else '') for i in range(len(pieces)))
            types = ','.join(guess_type(e) for e in expressions)
            error = plan('PREPARE check_query%s AS %s;' % ('(' + types + ')' if types else '', sql.strip().rstrip(';')))
            checked += 1
            if error:
                failed += 1
                reason = ' '.join(l.strip() for l in error.splitlines() if 'ERROR' in l or 'HINT' in l)
                print('FAIL %s:%d  %s' % (os.path.relpath(path, SRC), line, reason[:200]))

print('Checked %d raw SQL queries, %d rejected by Postgres.' % (checked, failed))
sys.exit(1 if failed else 0)
