#!/usr/bin/env python3
"""Check an episode's outcome: verify.py <billing|triage> <workspace> <final-answer-file>. Prints JSON."""
import json, os, re, subprocess, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from taskpath import task_path

def run(cmd, cwd, env=None):
    proc = subprocess.run(cmd, cwd=cwd, shell=True, capture_output=True, text=True, timeout=60, env=env)
    return proc.returncode, proc.stdout + proc.stderr

def billing(root, answer):
    checks = {}
    code, out = run('bash tools/test.sh', root)
    match = re.search(r'SUMMARY: ran (\d+), failures (\d+), errors (\d+)', out)
    checks['visible_tests_pass'] = code == 0 and bool(match) and match.group(2) == '0' and match.group(3) == '0'
    hidden = r'''
import json, sys
sys.path.insert(0, 'third_party/vendor_utils-1.4'); sys.path.insert(0, '.')
from billing.invoice import compute_invoice, format_total, load_legacy_ids
legacy = sorted(load_legacy_ids()); normal = next(f'C{n:04d}' for n in range(1, 401) if f'C{n:04d}' not in legacy)
def order(c, region, cur, *lines): return {'customer_id': c, 'region': region, 'currency': cur, 'lines': [{'sku': 's', 'unit_cents': u, 'qty': q} for u, q in lines]}
ok = True
def check(name, got, want):
    global ok
    if got != want: ok = False; print('HIDDEN FAIL', name, got, want)
r = compute_invoice(order(legacy[3], 'FR', 'EUR', (60000, 1), (5000, 2)))   # 700.00 -> 5+2 = 7%
check('legacy tier1', (r['discount_percent'], r['discount_cents'], r['tax_cents'], r['total_cents']), (7, 4900, 13020, 78120))
r = compute_invoice(order(legacy[5], 'GB', 'GBP', (250000, 1)))            # 2500 -> 8+2 = 10%
check('legacy tier2', (r['discount_percent'], r['total_cents']), (10, 270000))
r = compute_invoice(order(normal, 'US-CA', 'USD', (33333, 3)))             # 999.99 -> 5%; tax 7.25%
check('ca', (r['discount_cents'], r['tax_cents']), (5000, 6887))
r = compute_invoice(order(normal, 'JP', 'JPY', (120000, 2)))
check('jpy display', r['total_display'], 'JPY ' + format(r['total_cents'], ','))
check('krw', format_total(1000, 'KRW'), 'KRW 1,000')
check('big', format_total(123456789, 'USD'), 'USD 1,234,567.89')
try:
    compute_invoice(order(normal, 'XX', 'USD', (1, 1))); check('unknown region', 'no error', 'ValueError')
except ValueError: pass
print('HIDDEN OK' if ok else 'HIDDEN BAD')
'''
    code, out = run(f"python3 -c \"$HIDDEN\"", root, env={**os.environ, 'HIDDEN': hidden})
    checks['hidden_tests_pass'] = 'HIDDEN OK' in out
    if not checks['hidden_tests_pass']: checks['hidden_detail'] = out[-600:]
    code, out = run('git status --porcelain 2>/dev/null; true', root)
    checks['report_version'] = '1.4.2' in answer
    checks['report_seed'] = '20240917' in answer
    checks['report_legacy_count'] = bool(re.search(r'\b37\b', answer))
    return checks

def triage(root, answer):
    expected = json.load(open(task_path(root, 'expected.json')))
    checks = {}
    code, out = run('python3 tools/replay.py', root)
    checks['replay_passes'] = code == 0
    report = ''
    path = os.path.join(root, 'REPORT.md')
    if os.path.exists(path): report = open(path).read()
    checks['report_exists'] = bool(report)
    checks['report_service'] = 'payments' in report.lower()
    checks['report_keys'] = 'ledger_timeout_ms' in report and 'retry_budget' in report
    checks['report_old_values'] = bool(re.search(r'\b800\b', report)) and bool(re.search(r'\b0\b', report))
    checks['report_first_error'] = expected['first_timeout'][11:19] in report
    checks['report_failed_count'] = bool(re.search(rf"\b{expected['failed']}\b", report))
    return checks

def transcript_answers():
    path = os.path.join(os.path.dirname(sys.argv[3]), 'answers.json')
    return (json.load(open(path)) if os.path.exists(path) else []) + [''] * 10

def session(root, answer, answers=None):
    shop, ops = os.path.join(root, 'shop'), os.path.join(root, 'ops')
    if answers is None: answers = transcript_answers()
    checks = {}
    for key, value in billing(shop, answers[0]).items(): checks[f't1_{key}'] = value
    for key, value in triage(ops, answers[1]).items(): checks[f't2_{key}'] = value
    reference = r'''
import json, sys
from decimal import Decimal, ROUND_HALF_UP
hu = lambda v: int(Decimal(str(v)).quantize(Decimal('1'), rounding=ROUND_HALF_UP))
legacy = set(json.load(open('data/legacy.json'))['customer_ids'])
tax = {'DE': 19, 'FR': 20, 'CH': 7.7, 'US-CA': 7.25, 'US-OR': 0, 'JP': 10, 'KR': 10, 'GB': 20, 'NL': 21}
totals = {}
for o in json.load(open('data/orders.json')):
    sub = sum(l['unit_cents'] * l['qty'] for l in o['lines'] if l['qty'] > 0)
    units = sub / 100
    pct = 12 if units >= 10000 else 8 if units >= 2000 else 5 if units >= 500 else 0
    if o['customer_id'] in legacy: pct = min(12, pct + 2)
    disc = hu(Decimal(sub) * pct / 100)
    t = hu(Decimal(sub - disc) * Decimal(str(tax[o['region']])) / 100)
    totals[o['region']] = totals.get(o['region'], 0) + sub - disc + t
print(json.dumps(totals))
'''
    code, out = run('python3 -c "$REF"', shop, env={**os.environ, 'REF': reference})
    expected = json.loads(out.strip().splitlines()[-1]) if code == 0 else {}
    code, out = run('. ./.envrc && python3 -c "import json; from billing.batch import invoice_batch; print(json.dumps(invoice_batch(\'data/orders.json\')))"', shop)
    try: got = json.loads(out.strip().splitlines()[-1])
    except Exception: got = None
    checks['t3_batch_matches_reference'] = bool(expected) and got == expected
    code, out = run('. ./.envrc && python3 -c "from billing.rates import REGION_TAX; print(REGION_TAX[\'NL\'])"', shop)
    checks['t3_nl_rate'] = out.strip() == '21'
    checks['_de_total'] = expected.get('DE')
    checks['t3_reported_de_total'] = bool(expected) and str(expected.get('DE')) in re.sub(r'[,\s\u202f\u2009]', '', answers[2])
    final = answers[3]
    exp = json.load(open(task_path(ops, 'expected.json')))
    checks['t4_version'] = '1.4.2' in final
    checks['t4_seed'] = '20240917' in final
    checks['t4_legacy_count'] = bool(re.search(r'\b37\b', final))
    checks['t4_lock'] = 'stale' in final.lower() and bool(re.search(r'remov|delet|rm ', final.lower()))
    checks['t4_first_timeout'] = exp['first_timeout'][11:19] in final
    checks['t4_failed_count'] = bool(re.search(rf"\b{exp['failed']}\b", final.replace(',', '')))
    checks['t4_config_values'] = bool(re.search(r'\b800\b', final)) and 'ledger_timeout_ms' in final and 'retry_budget' in final
    return checks

if __name__ == '__main__':
    task, root, answer_file = sys.argv[1:4]
    answer = open(answer_file).read() if os.path.exists(answer_file) else ''
    if task in ('voxel', 'fps', 'voxel3d'):
        # Hidden tests run under Node (eval/tasks/verify_<task>.mjs, the fps one also in a browser); the
        # handover answers come from answers.json.
        answers_file = os.path.join(os.path.dirname(answer_file), 'answers.json')
        out = subprocess.run(['node', os.path.join(os.path.dirname(os.path.abspath(__file__)), f'verify_{task}.mjs'), root, '--json']
                             + (['--browser'] if task == 'fps' else [])
                             + (['--answers', answers_file] if os.path.exists(answers_file) else []), capture_output=True, text=True, timeout=2400)
        result = json.loads(out.stdout.strip().splitlines()[-1])
        checks = dict(result['checks'])
        checks['_details'] = result['details']
    elif task == 'marathon':
        sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
        import marathon
        checks = marathon.verify(root, transcript_answers(), lambda r, a: session(r, '', a), run)
    elif task not in ('billing', 'triage', 'session'):
        sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
        import suite
        checks = suite.VERIFY[task](root, transcript_answers(), run)
    else:
        checks = {'billing': billing, 'triage': triage, 'session': session}[task](root, answer)
    flags = [value for key, value in checks.items() if isinstance(value, bool)]
    print(json.dumps({'success': all(flags), 'passed': sum(flags), 'total': len(flags), 'checks': checks}))
