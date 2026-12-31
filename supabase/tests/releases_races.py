"""Run only against a fresh disposable PG15 database with all migrations.
Requires installed psql; environment PGHOST/PGPORT/PGDATABASE selects local DB.
All fixtures are synthetic. No third party Python modules are needed.
"""
import json
import os
import subprocess
import time

os.environ['PGOPTIONS'] = '-c timezone=UTC'
PSQL = os.environ.get('AZCADE_PG_BIN', '/opt/homebrew/opt/postgresql@15/bin') + '/psql'


def query(sql, app=None, check=True):
    env = dict(os.environ, PGAPPNAME=app or 'release513assert')
    return subprocess.run([PSQL, '-XAtq', '-v', 'ON_ERROR_STOP=1', '-c', sql],
                          env=env, text=True, capture_output=True, check=check)


def start(sql, app):
    return subprocess.Popen([PSQL, '-XAtq', '-v', 'ON_ERROR_STOP=1', '-c', sql],
                            env=dict(os.environ, PGAPPNAME=app), text=True,
                            stdout=subprocess.PIPE, stderr=subprocess.PIPE)


def sleeping(app):
    deadline = time.monotonic() + 5
    while time.monotonic() < deadline:
        if query("select count(*) from pg_stat_activity where application_name='" + app + "' and wait_event='PgSleep'").stdout.strip() == '1':
            return
        time.sleep(.02)
    raise AssertionError('publisher did not reach held transaction')


def finish(process):
    out, err = process.communicate(timeout=10)
    assert process.returncode == 0, err
    return out


def publish(n):
    return "select * from azcade_admin.approve_and_publish_revision(md5('release513reviewer')::uuid,md5('release513game%d')::uuid,md5('release513revision%d')::uuid);" % (n, n)


subprocess.run([PSQL, '-Xq', '-v', 'ON_ERROR_STOP=1', '-v', 'release_race_setup=1',
                '-f', 'supabase/tests/releases.sql'], check=True, stdout=subprocess.DEVNULL)
a = start('begin;' + publish(4) + 'select pg_sleep(1);commit;', 'release513first')
sleeping('release513first')
b = start(publish(5), 'release513second')
reader = start('select azcade_releases.get_release_page(null,50);', 'release513reader')
finish(a)
finish(b)
page = json.loads(finish(reader))
seen = {x['slug'] for x in page['items']}
assert 'release513-4' in seen, 'snapshot skipped earlier committed publication'
latest = json.loads(query('select azcade_releases.get_release_page(null,50)').stdout)
assert {'release513-4', 'release513-5'} <= {x['slug'] for x in latest['items']}
# Snapshot data remains unchanged after subsequent publications.
assert page == json.loads(query("select jsonb_build_object('snapshotId',s.id,'asOf',s.as_of,'items',(select jsonb_agg(i.item order by i.ordinal) from azcade_releases.snapshot_items i where i.snapshot_id=s.id),'nextCursor',null,'complete',true) from azcade_releases.snapshots s where id='%s';" % page['snapshotId']).stdout)

query("select azcade_sdk.provision_android_registration(md5('release513game1')::uuid,md5('release513revision1')::uuid,repeat('a',64),'com.example.synthetic',repeat('c',64),'Synthetic release race','synthetic evidence');")
version = query("select azcade_sdk.read_android_registration(md5('release513game1')::uuid)->>'registrationVersion'").stdout.strip()
query("select azcade_sdk.create_native_handoff(repeat('9',64),md5('release513game1')::uuid,repeat('3',32),null,'{}',%s)" % version)
a = start("begin;update azcade_builder.games set published_revision_id=null where id=md5('release513game1')::uuid;select pg_sleep(1);commit;", 'release513withdraw')
sleeping('release513withdraw')
b = start("select azcade_sdk.exchange_handoff_for_sdk(repeat('9',64),md5('release513game1')::uuid,true)", 'release513exchange')
finish(a)
out, err = b.communicate(timeout=10)
assert b.returncode != 0 and 'LOGIN_REGISTRATION_CHANGED' in err, err
query("update azcade_builder.games set published_revision_id=md5('release513revision1')::uuid where id=md5('release513game1')::uuid")
assert query("select consumed_at is null from azcade_sdk.handoffs where code=repeat('9',64)").stdout.strip() == 't'
assert query("select azcade_sdk.read_android_registration(md5('release513game1')::uuid) is null").stdout.strip() == 't'
assert json.loads(query("select azcade_releases.get_game_release('release513-1')").stdout)['publicationVersion'] == 6
print('PASS: two-game publication/snapshot ordering and native withdrawal/exchange/republish race')

# Replacing the APK must fence an in-flight round before any submit/award, too.
query("select azcade_sdk.provision_android_registration(md5('release513game1')::uuid,md5('release513revision1')::uuid,repeat('a',64),'com.example.synthetic',repeat('c',64),'Synthetic replacement race','synthetic replacement evidence');")
version = query("select azcade_sdk.read_android_registration(md5('release513game1')::uuid)->>'registrationVersion'").stdout.strip()
started = json.loads(query("select azcade_sdk.start_native_round(md5('release513game1')::uuid,repeat('3',32),null,repeat('7',32),%s)" % version).stdout)
query("select azcade_sdk.create_native_handoff(repeat('8',64),md5('release513game1')::uuid,repeat('3',32),null,'{}',%s)" % version)
query("""do $$
declare g uuid:=md5('release513game1')::uuid; r uuid:=md5('release513replacement')::uuid; a record;
begin
 insert into azcade_builder.revisions(id,game_id,metadata) values(r,g,'{"name":"Synthetic replacement"}');
 update azcade_builder.games set draft_revision_id=r where id=g;
 select * into a from azcade_builder.create_r2_upload(md5('release513owner')::uuid,g,r,'apks/'||g||'/'||r||'/'||repeat('b',64)||'.apk',11,repeat('b',64));
 perform * from azcade_builder.confirm_r2_upload(md5('release513owner')::uuid,a.id);
 update azcade_builder.revisions set review_state='inReview',submitted_at=clock_timestamp() where id=r;
end $$;""")
a = start("begin;select * from azcade_admin.approve_and_publish_revision(md5('release513reviewer')::uuid,md5('release513game1')::uuid,md5('release513replacement')::uuid);select pg_sleep(1);commit;", 'release513replace')
sleeping('release513replace')
b = start("select azcade_sdk.submit_native_round('%s',md5('release513game1')::uuid,repeat('3',32),repeat('7',32),'complete',0,0,null,0,25,500,%s)" % (started['round_id'], version), 'release513submit')
finish(a)
out, err = b.communicate(timeout=10)
assert b.returncode != 0 and 'LOGIN_REGISTRATION_CHANGED' in err, err
assert query("select submitted_at is null from azcade_sdk.rounds where id='%s'" % started['round_id']).stdout.strip() == 't'
assert query("select consumed_at is null from azcade_sdk.handoffs where code=repeat('8',64)").stdout.strip() == 't'
current = json.loads(query("select azcade_releases.get_game_release('release513-1')").stdout)
assert current['publicationVersion'] == 7 and current['release']['byteLength'] is None
assert current['release']['identityVerification']['status'] == 'unverified'
print('PASS: same-game APK replacement fences native round submit and retains exact proof binding')
