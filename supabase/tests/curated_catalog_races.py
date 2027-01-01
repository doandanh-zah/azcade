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


subprocess.run([PSQL, '-Xq', '-v', 'ON_ERROR_STOP=1', '-v', 'curated_race_setup=1',
                '-f', 'supabase/tests/curated_catalog.sql'], check=True,
               stdout=subprocess.DEVNULL)
query("""do $$
declare g uuid:=md5('curated525game1')::uuid; r uuid:=md5('curated525replacement')::uuid; a record;
begin
 insert into azcade_builder.revisions(id,game_id,metadata) values(r,g,'{"name":"Synthetic replacement"}');
 update azcade_builder.games set draft_revision_id=r where id=g;
 select * into a from azcade_builder.create_r2_upload(md5('curated525owner')::uuid,g,r,'apks/'||g||'/'||r||'/'||repeat('b',64)||'.apk',10,repeat('b',64));
 perform * from azcade_builder.confirm_r2_upload(md5('curated525owner')::uuid,a.id);
 update azcade_builder.revisions set review_state='inReview',submitted_at=clock_timestamp() where id=r;
end $$;""")
before = json.loads(query("select azcade_curated.read_details('curated525-1')"))
a = start("begin;select azcade_curated.publish_details(md5('curated525game1')::uuid,md5('curated525revision1')::uuid,'{\"descriptionLong\":\"Synthetic concurrent old source\"}','owner','editor');select pg_sleep(1);commit;", 'curated525writer')
sleeping('curated525writer')
b = start("select * from azcade_admin.approve_and_publish_revision(md5('curated525reviewer')::uuid,md5('curated525game1')::uuid,md5('curated525replacement')::uuid)", 'curated525publish')
assert before == json.loads(query("select azcade_curated.read_details('curated525-1')")), 'uncommitted source leaked'
finish(a)
finish(b)
after = json.loads(query("select azcade_curated.read_details('curated525-1')"))
assert after['availability'] == 'notProvided' and after['descriptionLong'] is None, 'previous revision source leaked'
assert after['snapshotId'] != before['snapshotId']
# A long-running read retains its one MVCC snapshot across a concurrent withdrawal.
reader = start("with pause as materialized(select pg_sleep(1)) select azcade_curated.read_details('curated525-1') from pause", 'curated525reader')
sleeping('curated525reader')
query("update azcade_builder.games set published_revision_id=null where id=md5('curated525game1')::uuid")
assert json.loads(finish(reader)) == after, 'single statement mixed publication snapshots'
assert query("select azcade_curated.read_details('curated525-1') is null") == 't'
print('PASS: curation/publication serialization, replacement privacy, single-statement MVCC withdrawal consistency')
