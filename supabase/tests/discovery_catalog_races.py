"""Synthetic, disposable PG15 only. Apply all migrations first, use PG* env.
Uses installed psql and Python standard library, with no TCP/dependencies needed.
"""
import json
import os
import subprocess
import time

PSQL = '/opt/homebrew/opt/postgresql@15/bin/psql'


def query(sql):
    return subprocess.run([PSQL, '-XAtq', '-v', 'ON_ERROR_STOP=1', '-c', sql],
                          text=True, capture_output=True, check=True).stdout.strip()


def start(sql, app):
    return subprocess.Popen([PSQL, '-XAtq', '-v', 'ON_ERROR_STOP=1', '-c', sql],
                            env=dict(os.environ, PGAPPNAME=app), text=True,
                            stdout=subprocess.PIPE, stderr=subprocess.PIPE)


def sleeping(app):
    deadline = time.monotonic()+5
    while time.monotonic() < deadline:
        if query("select count(*) from pg_stat_activity where application_name='%s' and wait_event='PgSleep'" % app) == '1':
            return
        time.sleep(.02)
    raise AssertionError('transaction did not reach barrier')


def finish(p):
    out, err = p.communicate(timeout=10)
    assert p.returncode == 0, err
    return out


subprocess.run([PSQL, '-Xq', '-v', 'ON_ERROR_STOP=1', '-v', 'discovery_race_setup=1', '-f', 'supabase/tests/discovery_catalog.sql'], check=True, stdout=subprocess.DEVNULL)
before = json.loads(query("select azcade_curated.read_discovery()"))
a = start("begin;select azcade_curated.publish_discovery(jsonb_set(collections,'{0,title}','\"Synthetic concurrent publication\"'),stories,'private-concurrent-editor','private-concurrent-rights') from azcade_curated.discovery_publications order by version desc limit 1;select pg_sleep(1);commit;", 'discovery529curator')
sleeping('discovery529curator')
b = start("update azcade_builder.games set published_revision_id=null where id=md5('discovery529game1')::uuid", 'discovery529withdraw')
assert before == json.loads(query("select azcade_curated.read_discovery()")), 'uncommitted curation leaked'
reader = start("with pause as materialized(select pg_sleep(2)) select azcade_curated.read_discovery() from pause", 'discovery529reader')
sleeping('discovery529reader')
finish(a)
finish(b)
assert before == json.loads(finish(reader)), 'read mixed curation/publication snapshots'
after = json.loads(query("select azcade_curated.read_discovery()"))
assert after['collections'][0]['title'] == 'Synthetic concurrent publication'
assert after['collections'][0]['gameSlugs'] == [] and after['stories'][0]['gameSlugs'] == []
assert after['snapshotId'] != before['snapshotId']
assert after == json.loads(query("select azcade_curated.read_discovery()")), 'unchanged GET unstable'
print('PASS: curator/publication lock order and single-snapshot withdrawal consistency')
