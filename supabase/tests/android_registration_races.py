"""Run only against a fresh disposable SSD socket cluster after migrations."""
import os
from pathlib import Path
import subprocess
import time

root = os.environ['AZCADE_SSD_ROOT']
assert os.environ['PGHOST'].startswith(root + '/'), 'SSD Unix socket required'
psql = os.environ.get('AZCADE_PSQL', '/opt/homebrew/opt/postgresql@15/bin/psql')
base = [psql, '-X', '-Atq', '-v', 'ON_ERROR_STOP=1']

def sql(query):
    return subprocess.run(base + ['-c', query], text=True, capture_output=True)

def checked(query):
    result = sql(query)
    assert result.returncode == 0, result.stderr
    return result.stdout.strip()

fixture = Path(__file__).with_name('android_registration.sql').read_text()
seed = subprocess.run(base, input=fixture.replace('rollback;', 'commit;'), text=True, capture_output=True)
assert seed.returncode == 0, seed.stderr
game = '10000000-0000-4000-8000-000000000425'
revision = '20000000-0000-4000-8000-000000000425'
provision = f"select azcade_sdk.provision_android_registration('{game}','{revision}',repeat('a',64),'com.example.synthetic',repeat('b',64),'Synthetic','synthetic race evidence')"
replacement = '20000000-0000-4000-8000-000000000427'
checked(f"insert into azcade_builder.revisions(id,game_id,metadata) values('{replacement}','{game}', '{{\"name\":\"Synthetic replacement\"}}')")
checked(f"update azcade_builder.games set draft_revision_id='{replacement}' where id='{game}'")
checked(f"select azcade_builder.create_r2_upload('00000000-0000-4000-8000-000000000425','{game}','{replacement}','apks/{game}/{replacement}/" + 'b'*64 + ".apk',11,repeat('b',64))")
checked(f"select azcade_builder.confirm_r2_upload('00000000-0000-4000-8000-000000000425',id) from azcade_builder.r2_artifacts where revision_id='{replacement}'")
checked(f"update azcade_builder.revisions set review_state='inReview',submitted_at=clock_timestamp() where id='{replacement}'")
checked(f"select azcade_admin.approve_and_publish_revision('00000000-0000-4000-8000-000000000426','{game}','{replacement}')")
passed = 0
for mutation in ['revoke', 'unpublish', 'replacement']:
    for operation in ['create', 'exchange', 'start', 'submit', 'replay']:
        for mutation_first in [False, True]:
            checked(f"update azcade_builder.games set published_revision_id='{revision}' where id='{game}'")
            checked(provision)
            version = checked(f"select generation from azcade_sdk.android_registration_epochs where game_id='{game}'")
            nonce = f'{passed + 200:032x}'
            code = f'{passed + 200:064x}'
            checked(f"select azcade_sdk.create_native_handoff('{code}','{game}',repeat('4',32),repeat('5',32),'{{}}',{version})")
            round_id = checked(f"select azcade_sdk.start_native_round('{game}',repeat('4',32),repeat('5',32),'{nonce}',{version},1000)->>'round_id'")
            submit = f"select azcade_sdk.submit_native_round('{round_id}','{game}',repeat('4',32),'{nonce}','complete',0,0,null,0,25,100000,{version})"
            if operation == 'replay':
                checked(submit)
            before = checked('select count(*) from azcade_sdk.azc_ledger')
            commands = {
                'create': f"select azcade_sdk.create_native_handoff('{passed+900:064x}','{game}',repeat('4',32),null,'{{}}',{version})",
                'exchange': f"select azcade_sdk.exchange_handoff_for_sdk('{code}','{game}',true)",
                'start': f"select azcade_sdk.start_native_round('{game}',repeat('4',32),null,'{passed+900:032x}',{version},1000)",
                'submit': submit, 'replay': submit,
            }
            change = (f"select azcade_sdk.invalidate_android_registration('{game}','synthetic race')" if mutation == 'revoke'
                      else f"update azcade_builder.games set published_revision_id={'null' if mutation == 'unpublish' else chr(39)+replacement+chr(39)} where id='{game}'")
            first, second = (change, commands[operation]) if mutation_first else (commands[operation], change)
            # Wait until the first transaction is actually holding its locks in pg_sleep.
            app = f'azcade425race{passed}'
            env = dict(os.environ, PGAPPNAME=app)
            proc = subprocess.Popen(base + ['-c', f'begin; {first}; select pg_sleep(0.4); commit;'], env=env, text=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
            for _ in range(100):
                if checked(f"select count(*) from pg_stat_activity where application_name='{app}' and wait_event='PgSleep'") == '1':
                    break
                time.sleep(0.01)
            else:
                raise AssertionError('first transaction did not reach lock barrier')
            result = sql(second)
            _, error = proc.communicate()
            assert proc.returncode == 0, error
            assert (result.returncode != 0) == mutation_first, (operation, mutation_first, result.stderr)
            if mutation_first:
                assert 'LOGIN_REGISTRATION_CHANGED' in result.stderr
            after = checked('select count(*) from azcade_sdk.azc_ledger')
            expected_delta = int(operation == 'submit' and not mutation_first)
            assert int(after) - int(before) == expected_delta, 'award/replay race changed ledger incorrectly'
            if mutation_first and operation == 'exchange':
                assert checked(f"select consumed_at is null from azcade_sdk.handoffs where code='{code}'") == 't'
            passed += 1
print(f'{passed} mutation/operation races passed, both commit orders; ledger and consumption checked')
