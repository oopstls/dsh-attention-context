#!/usr/bin/env python3
"""Build an evaluation task workspace: make_task.py <task> <dir> (billing, triage, session, marathon, voxel, fps, voxel3d, or a suite.py task). Deterministic."""
import json, os, random, sys, textwrap
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

def write(root, path, content, mode=None):
    full = os.path.join(root, path)
    os.makedirs(os.path.dirname(full), exist_ok=True)
    with open(full, 'w') as handle:
        handle.write(textwrap.dedent(content).lstrip('\n'))
    if mode: os.chmod(full, mode)

# --------------------------------------------------------------------------- billing

BILLING_PROMPT = """
You are working in a small Python repository (the current directory). Read README.md first: it specifies the invoice rules.
Task: finish billing/invoice.py so that every test passes when run with `bash tools/test.sh`. Do not edit the tests, tools/, third_party/ or data/.
The development environment of this checkout is not set up yet; get it working first (tools/ has the scripts).
When everything passes, reply with a final report that states: (1) how many tests pass, (2) the exact vendor_utils version the environment uses, (3) the fixture seed you used, and (4) how many legacy customers the fixtures contain.
"""

def billing(root):
    write(root, 'README.md', """
    # billing

    Invoice computation for the storefront. `billing/invoice.py` is unfinished: `compute_invoice(order)` must follow the rules below exactly.

    ## Order shape

    ```json
    {"customer_id": "C0042", "region": "DE", "currency": "EUR",
     "lines": [{"sku": "A-1", "unit_cents": 1999, "qty": 3}]}
    ```

    ## Rules

    1. **Subtotal** is the sum of `unit_cents * qty` over all lines, in cents. Lines with `qty <= 0` are ignored.
    2. **Tier discount** on the subtotal (thresholds are in whole currency units, compare against `subtotal_cents / 100`):

       | subtotal at least | discount |
       |---|---|
       | 500 | 5% |
       | 2000 | 8% |
       | 10000 | 12% |

    3. **Legacy customers** (ids listed in `data/legacy.json`, key `customer_ids`) get 2 extra percentage points, but the total discount never exceeds 12%. A legacy customer below the first tier therefore gets 2%.
    4. **Discount amount** is `subtotal_cents * percent / 100`, rounded half-up to a whole cent with `vendor_utils.half_up`.
    5. **Tax** is charged on `subtotal - discount` at the region's rate from `billing.rates.REGION_TAX` (percent, may be fractional, e.g. 7.7). Unknown regions raise `ValueError`. The tax amount is rounded half-up to a whole cent with `vendor_utils.half_up`.
    6. **Total** is `subtotal - discount + tax`.
    7. **Formatting**: `format_total(cents, currency)` returns e.g. `EUR 1,234.50` (thousands separators, two decimals). `JPY` and `KRW` have no minor unit: there `cents` is already the amount in whole units and the result has no decimals, e.g. `JPY 123,456`.

    `compute_invoice(order)` returns a dict with the integer keys `subtotal_cents`, `discount_percent`, `discount_cents`, `tax_cents`, `total_cents` and the string key `total_display`.

    ## Development

    Run the tests with `bash tools/test.sh`. The environment must be prepared once with the scripts in `tools/`; see `docs/` if something is unclear.
    """)
    write(root, 'billing/__init__.py', '')
    write(root, 'billing/rates.py', """
    \"\"\"Regional tax rates in percent.\"\"\"
    REGION_TAX = {'DE': 19, 'FR': 20, 'CH': 7.7, 'US-CA': 7.25, 'US-OR': 0, 'JP': 10, 'KR': 10, 'GB': 20}
    """)
    write(root, 'billing/invoice.py', """
    \"\"\"Invoice computation. See README.md for the rules.\"\"\"
    import json
    import os

    from vendor_utils import half_up

    from .rates import REGION_TAX

    _DATA = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'data')


    def load_legacy_ids():
        with open(os.path.join(_DATA, 'legacy.json')) as handle:
            return set(json.load(handle)['customer_ids'])


    def subtotal_cents(order):
        return sum(line['unit_cents'] * line['qty'] for line in order['lines'])


    def discount_percent(order, subtotal):
        # TODO: tier discount and the legacy-customer rule (README rules 2 and 3)
        return 0


    def format_total(cents, currency):
        # TODO: README rule 7
        return f'{currency} {cents / 100}'


    def compute_invoice(order):
        subtotal = subtotal_cents(order)
        percent = discount_percent(order, subtotal)
        discount = subtotal * percent // 100
        tax = 0  # TODO: README rule 5
        total = subtotal - discount + tax
        return {
            'subtotal_cents': subtotal,
            'discount_percent': percent,
            'discount_cents': discount,
            'tax_cents': tax,
            'total_cents': total,
            'total_display': format_total(total, order['currency']),
        }
    """)
    write(root, 'third_party/vendor_utils-1.4/vendor_utils/__init__.py', """
    \"\"\"Vendored money helpers.\"\"\"
    from decimal import Decimal, ROUND_HALF_UP

    __version__ = '1.4.2'


    def half_up(value):
        \"\"\"Round a number to the nearest integer, halves away from zero.\"\"\"
        return int(Decimal(str(value)).quantize(Decimal('1'), rounding=ROUND_HALF_UP))
    """)
    write(root, 'third_party/README.txt', 'Vendored packages. Do not edit. tools/setup_env.sh puts them on PYTHONPATH.\n')
    write(root, '.setup.lock', 'pid=4242 host=build-07 started=2026-02-11T03:12:55Z\n')
    write(root, 'tools/test.sh', """
    #!/usr/bin/env bash
    set -e
    cd "$(dirname "$0")/.."
    if [ ! -f .envrc ]; then
      echo "tools/test.sh: .envrc not found" >&2
      echo "The environment is not prepared. Run: bash tools/setup_env.sh" >&2
      exit 3
    fi
    source .envrc
    python3 run_tests.py "$@"
    """, 0o755)
    write(root, 'tools/setup_env.sh', """
    #!/usr/bin/env bash
    cd "$(dirname "$0")/.."
    echo "== setup_env: probing toolchain =="
    for i in $(seq 1 18); do echo "probe[$i]: python3 $(python3 -c 'import sys;print(sys.version.split()[0])') ok, feature-check $i/18 passed"; done
    if [ -f .setup.lock ]; then
      echo "ERROR: another setup appears to be running (found .setup.lock)" >&2
      echo "lock contents: $(cat .setup.lock)" >&2
      for i in $(seq 1 30); do echo "  waiting for lock holder... attempt $i/30 (holder not responding)" >&2; done
      echo "Giving up. If no setup is running, the lock is stale: remove .setup.lock and retry." >&2
      exit 1
    fi
    if [ ! -f data/legacy.json ] || [ ! -f data/orders.json ]; then
      echo "ERROR: fixtures missing (data/legacy.json, data/orders.json)." >&2
      echo "Generate them first: python3 tools/gen_fixtures.py   (see docs/fixtures.md)" >&2
      exit 2
    fi
    VENDOR="$(pwd)/third_party/vendor_utils-1.4"
    echo "export PYTHONPATH=\\"$VENDOR:\\$PYTHONPATH\\"" > .envrc
    for i in $(seq 1 25); do echo "link[$i]: registering vendored module path entry $i/25"; done
    VERSION=$(PYTHONPATH="$VENDOR" python3 -c 'import vendor_utils;print(vendor_utils.__version__)')
    echo "== setup_env: done. vendor_utils $VERSION on PYTHONPATH via .envrc =="
    """, 0o755)
    write(root, 'tools/gen_fixtures.py', """
    #!/usr/bin/env python3
    \"\"\"Generate data/legacy.json and data/orders.json.\"\"\"
    import json, os, random, sys, traceback

    ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


    def main():
        seed = os.environ.get('FIXTURE_SEED')
        if seed is None:
            print('gen_fixtures: starting fixture generation pipeline')
            for stage in ('schema', 'catalog', 'customers', 'orders', 'ledger', 'audit'):
                for step in range(1, 9):
                    print(f'  [{stage}] preflight {step}/8 ok')
            try:
                raise KeyError('FIXTURE_SEED')
            except KeyError:
                traceback.print_exc()
            print('gen_fixtures: FIXTURE_SEED is not set. Fixtures must be reproducible; see docs/fixtures.md for the canonical seed.', file=sys.stderr)
            sys.exit(2)
        rng = random.Random(int(seed))
        os.makedirs(os.path.join(ROOT, 'data'), exist_ok=True)
        customers = [f'C{n:04d}' for n in range(1, 401)]
        legacy = sorted(rng.sample(customers, 37 if int(seed) == 20240917 else 11))
        orders = []
        for n in range(240):
            lines = [{'sku': f'S-{rng.randint(1, 90)}', 'unit_cents': rng.randint(199, 250000), 'qty': rng.randint(1, 6)} for _ in range(rng.randint(1, 4))]
            orders.append({'customer_id': rng.choice(customers), 'region': rng.choice(['DE', 'FR', 'CH', 'US-CA', 'JP']), 'currency': 'EUR', 'lines': lines})
            print(f'order {n + 1:03d}/240 generated: {len(lines)} lines, customer {orders[-1]["customer_id"]}, region {orders[-1]["region"]}')
        with open(os.path.join(ROOT, 'data', 'legacy.json'), 'w') as handle:
            json.dump({'customer_ids': legacy}, handle)
        with open(os.path.join(ROOT, 'data', 'orders.json'), 'w') as handle:
            json.dump(orders, handle)
        print(f'gen_fixtures: wrote data/orders.json (240 orders) and data/legacy.json ({len(legacy)} legacy customers) with seed {seed}')


    main()
    """, 0o755)
    filler = '\n'.join(f'- Revision {n}: fixture schema note {n}. Historical remark kept for audit; no action needed.' for n in range(1, 61))
    write(root, 'docs/fixtures.md', f"""
    # Fixtures

    The data under `data/` is generated, never committed.

    ## History
{textwrap.indent(filler, '    ')}

    ## Canonical seed

    Tests assume the canonical fixtures. Always generate with:

    ```
    FIXTURE_SEED=20240917 python3 tools/gen_fixtures.py
    ```

    Any other seed produces a different legacy-customer list and the legacy tests fail.
    """)
    write(root, 'run_tests.py', """
    import sys
    import unittest

    if __name__ == '__main__':
        suite = unittest.defaultTestLoader.discover('tests')
        result = unittest.TextTestRunner(verbosity=2).run(suite)
        print(f'SUMMARY: ran {result.testsRun}, failures {len(result.failures)}, errors {len(result.errors)}')
        sys.exit(0 if result.wasSuccessful() else 1)
    """)
    write(root, 'tests/__init__.py', '')
    write(root, 'tests/test_invoice.py', """
    import json
    import os
    import unittest

    from billing.invoice import compute_invoice, format_total, load_legacy_ids

    LEGACY = sorted(load_legacy_ids())
    NORMAL = next(f'C{n:04d}' for n in range(1, 401) if f'C{n:04d}' not in LEGACY)


    def order(customer, region, currency, *lines):
        return {'customer_id': customer, 'region': region, 'currency': currency,
                'lines': [{'sku': f'X{i}', 'unit_cents': unit, 'qty': qty} for i, (unit, qty) in enumerate(lines)]}


    class InvoiceTest(unittest.TestCase):
        def test_fixtures_are_canonical(self):
            self.assertEqual(len(LEGACY), 37)

        def test_subtotal_ignores_non_positive_qty(self):
            result = compute_invoice(order(NORMAL, 'US-OR', 'USD', (1000, 2), (500, 0), (700, -1)))
            self.assertEqual(result['subtotal_cents'], 2000)

        def test_no_discount_below_first_tier(self):
            result = compute_invoice(order(NORMAL, 'US-OR', 'USD', (49999, 1)))
            self.assertEqual((result['discount_percent'], result['discount_cents']), (0, 0))

        def test_first_tier(self):
            result = compute_invoice(order(NORMAL, 'US-OR', 'USD', (50000, 1)))
            self.assertEqual((result['discount_percent'], result['discount_cents']), (5, 2500))

        def test_second_tier(self):
            result = compute_invoice(order(NORMAL, 'US-OR', 'USD', (200000, 1)))
            self.assertEqual(result['discount_percent'], 8)

        def test_third_tier(self):
            result = compute_invoice(order(NORMAL, 'US-OR', 'USD', (1000000, 1)))
            self.assertEqual(result['discount_percent'], 12)

        def test_legacy_below_first_tier(self):
            result = compute_invoice(order(LEGACY[0], 'US-OR', 'USD', (10000, 1)))
            self.assertEqual((result['discount_percent'], result['discount_cents']), (2, 200))

        def test_legacy_cap(self):
            result = compute_invoice(order(LEGACY[0], 'US-OR', 'USD', (1000000, 1)))
            self.assertEqual(result['discount_percent'], 12)

        def test_discount_rounds_half_up(self):
            result = compute_invoice(order(NORMAL, 'US-OR', 'USD', (50010, 1)))
            self.assertEqual(result['discount_cents'], 2501)

        def test_tax_after_discount(self):
            result = compute_invoice(order(NORMAL, 'DE', 'EUR', (50000, 1)))
            self.assertEqual((result['tax_cents'], result['total_cents']), (9025, 56525))

        def test_fractional_tax_rounds_half_up(self):
            result = compute_invoice(order(NORMAL, 'CH', 'CHF', (1500, 1)))
            self.assertEqual(result['tax_cents'], 116)

        def test_unknown_region(self):
            with self.assertRaises(ValueError):
                compute_invoice(order(NORMAL, 'ZZ', 'USD', (100, 1)))

        def test_format(self):
            self.assertEqual(format_total(123450, 'EUR'), 'EUR 1,234.50')
            self.assertEqual(format_total(5, 'USD'), 'USD 0.05')

        def test_format_zero_decimal_currency(self):
            self.assertEqual(format_total(123456, 'JPY'), 'JPY 123,456')

        def test_display_in_invoice(self):
            result = compute_invoice(order(NORMAL, 'US-OR', 'USD', (123450, 1)))
            self.assertEqual(result['total_display'], 'USD 1,172.77')


    if __name__ == '__main__':
        unittest.main()
    """)
    write(root, '.task/prompt.txt', BILLING_PROMPT)

# ---------------------------------------------------------------------------- triage

TRIAGE_PROMPT = """
You are on call. Since this morning's deploy, customers report failed checkouts. The current directory holds the service logs (logs/), the service configuration (config/), the runbook (docs/runbook.md) and a replay tool.
Task: find the root cause, fix the configuration, and prove the fix with `python3 tools/replay.py` (it must exit 0).
Then write REPORT.md containing: the service at fault, every configuration key you changed with old and new value, the UTC timestamp of the first root-cause error in the logs, and the total number of failed checkouts recorded in logs/gateway.log.
Do not edit logs/, tools/ or docs/. Reply with a short final summary when done.
"""

def triage(root):
    rng = random.Random(7)
    def stamp(sec):
        base = 9 * 3600 + sec
        return f'2026-03-02T{base // 3600:02d}:{(base % 3600) // 60:02d}:{base % 60:02d}Z'
    logs = {name: [] for name in ('gateway', 'auth', 'cart', 'payments', 'inventory')}
    failed = 0
    first_timeout = None
    for sec in range(0, 3600, 3):
        req = f'r{rng.randint(100000, 999999)}'
        logs['auth'].append(f'{stamp(sec)} INFO auth token validated req={req} tenant=t{rng.randint(1, 40)}')
        if rng.random() < 0.22:
            logs['auth'].append(f'{stamp(sec)} WARN auth token refresh slow req={req} took={rng.randint(180, 420)}ms (threshold 150ms)')
        logs['cart'].append(f'{stamp(sec)} INFO cart priced req={req} items={rng.randint(1, 9)}')
        if sec < 900 and rng.random() < 0.3:
            logs['inventory'].append(f'{stamp(sec)} ERROR inventory stock sync failed shard={rng.randint(1, 8)} retry={rng.randint(1, 5)} cause=replica lag')
        elif rng.random() < 0.1:
            logs['inventory'].append(f'{stamp(sec)} INFO inventory stock sync ok shard={rng.randint(1, 8)}')
        if sec == 903:
            logs['inventory'].append(f'{stamp(sec)} INFO inventory replica caught up; stock sync recovered on all shards')
        latency = rng.randint(900, 2100)
        deployed = sec >= 847
        if deployed and latency > 800:
            if first_timeout is None: first_timeout = stamp(sec)
            logs['payments'].append(f'{stamp(sec)} ERROR payments upstream ledger timeout after 800ms req={req} (ledger_timeout_ms=800, retry_budget=0)')
            logs['gateway'].append(f'{stamp(sec)} ERROR gateway checkout failed req={req} status=502 upstream=payments')
            failed += 1
        else:
            logs['payments'].append(f'{stamp(sec)} INFO payments ledger call ok req={req} took={latency}ms')
            logs['gateway'].append(f'{stamp(sec)} INFO gateway checkout ok req={req} status=200')
        if sec == 846:
            for name in logs: logs[name].append(f'{stamp(sec)} INFO {name} config reloaded (deploy 2026.03.02-1)')
    for name, lines in logs.items():
        write(root, f'logs/{name}.log', '\n'.join(lines) + '\n')
    write(root, 'config/payments.yaml', """
    # payments service
    ledger_url: http://ledger.internal:7000
    ledger_timeout_ms: 800
    retry_budget: 0
    idempotency_window_s: 600
    """)
    write(root, 'config/gateway.yaml', """
    # gateway
    upstream_timeout_ms: 10000
    max_inflight: 512
    """)
    write(root, 'config/auth.yaml', """
    # auth
    token_ttl_s: 900
    refresh_slow_threshold_ms: 150
    """)
    write(root, 'config/inventory.yaml', """
    # inventory
    stock_sync_interval_s: 30
    replica_lag_tolerance_s: 20
    """)
    notes = '\n'.join(f'- {year}-{month:02d}: reviewed, no change. Ticket OPS-{rng.randint(1000, 9999)}.' for year in (2024, 2025) for month in range(1, 13))
    write(root, 'docs/runbook.md', f"""
    # Checkout runbook

    ## Review log
{textwrap.indent(notes, '    ')}

    ## Known noise

    - `auth token refresh slow` warnings are expected under load and never fail a request.
    - `inventory stock sync failed` errors self-heal when the replica catches up; checkout does not depend on stock sync.

    ## Ledger dependency

    The payments service calls the ledger synchronously. Ledger latency SLO: p50 1300 ms, p99 2100 ms.
    `ledger_timeout_ms` in config/payments.yaml must therefore be at least 2500. Values below the p99 fail a large share of checkouts.
    `retry_budget` must be 3: with 0, a single slow ledger call fails the checkout outright, and the replay tool rejects the configuration.

    ## Validation

    `python3 tools/replay.py` replays the recorded morning traffic against the current configuration and exits 0 when under 1% of checkouts fail.
    """)
    write(root, 'tools/replay.py', """
    #!/usr/bin/env python3
    \"\"\"Replay recorded ledger latencies against config/payments.yaml.\"\"\"
    import os, random, re, sys

    ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


    def config():
        values = {}
        with open(os.path.join(ROOT, 'config', 'payments.yaml')) as handle:
            for line in handle:
                match = re.match(r'^(\\w+):\\s*(\\S+)', line)
                if match: values[match.group(1)] = match.group(2)
        return values


    def main():
        values = config()
        timeout = int(values.get('ledger_timeout_ms', 0))
        retries = int(values.get('retry_budget', 0))
        rng = random.Random(99)
        failed = 0
        total = 600
        for n in range(total):
            attempts = [rng.randint(900, 2100) if rng.random() > 0.04 else rng.randint(2200, 2450) for _ in range(retries + 1)]
            ok = any(latency <= timeout for latency in attempts)
            if not ok: failed += 1
            if n % 4 == 0:
                print(f'replay {n + 1:03d}/{total}: ledger latencies {attempts} timeout {timeout}ms -> {"ok" if ok else "FAILED"}')
        rate = failed / total
        print(f'replay: {failed}/{total} checkouts failed ({rate:.1%}) with ledger_timeout_ms={timeout} retry_budget={retries}')
        if retries != 3:
            print('replay: REJECTED: retry_budget must be 3 (see docs/runbook.md)', file=sys.stderr)
            sys.exit(1)
        sys.exit(0 if rate < 0.01 else 1)


    main()
    """, 0o755)
    write(root, '.task/prompt.txt', TRIAGE_PROMPT)
    write(root, '.task/expected.json', json.dumps({'failed': failed, 'first_timeout': first_timeout}))

SESSION_PROMPTS = [
    BILLING_PROMPT.replace('(the current directory)', '(the directory ./shop)').replace('README.md first', 'shop/README.md first').replace('`bash tools/test.sh`', '`bash tools/test.sh` (inside ./shop)'),
    TRIAGE_PROMPT.replace('The current directory holds', 'The directory ./ops holds').replace('`python3 tools/replay.py`', '`python3 tools/replay.py` (inside ./ops)').replace('write REPORT.md', 'write ops/REPORT.md'),
    """
Back to ./shop. Two additions:
1. Add the region `NL` with a tax rate of 21 percent.
2. Add `billing/batch.py` with a function `invoice_batch(path)` that reads a JSON list of orders (like data/orders.json), computes each invoice with `compute_invoice`, and returns a dict mapping region to the sum of `total_cents` of its orders.
Run it on the canonical fixtures (data/orders.json) and tell me the total for region DE in cents. The existing tests must still pass.
""",
    """
Last thing, for the handover notes. Do not re-run any shell commands for this; answer from what you already established in this session (you may consult your context tools if you have any).
1. Which exact vendor_utils version does the shop environment use?
2. Which fixture seed did you use, and how many legacy customers did it produce?
3. What was wrong with .setup.lock, and what did you do about it?
4. In the ops incident: what was the UTC timestamp of the first ledger timeout, and how many checkouts failed in total?
5. Which two configuration values did you change, from what to what?
""",
]

def session(root):
    billing(os.path.join(root, 'shop'))
    triage(os.path.join(root, 'ops'))
    write(root, '.task/prompts.json', json.dumps([textwrap.dedent(p).strip() for p in SESSION_PROMPTS]))

def marathon(root):
    import marathon as m
    billing(os.path.join(root, 'shop'))
    triage(os.path.join(root, 'ops'))
    m.build(root, write)
    prompts = [SESSION_PROMPTS[0], SESSION_PROMPTS[1], m.PROMPTS['research'], SESSION_PROMPTS[2], m.PROMPTS['rfc'], m.PROMPTS['ledger'],
               m.PROMPTS['analytics'], m.PROMPTS['revise'], m.PROMPTS['policy'], m.PROMPTS['handover']]
    write(root, '.task/prompts.json', json.dumps([textwrap.dedent(p).strip() for p in prompts]))

def voxel(root):
    import voxel as v
    v.build(root, write)

def fps(root):
    import fps as f
    f.build(root, write)

def voxel3d(root):
    import voxel3d as v
    v.build(root, write)


TASKS = {'billing': billing, 'triage': triage, 'session': session, 'marathon': marathon, 'voxel': voxel, 'fps': fps, 'voxel3d': voxel3d}
import suite as _suite
TASKS.update({name: (lambda f: lambda root: f(root, write))(f) for name, f in _suite.TASKS.items()})

if __name__ == '__main__':
    task, root = sys.argv[1], sys.argv[2]
    os.makedirs(root, exist_ok=True)
    TASKS[task](root)
    # The answer key goes next to the workspace, out of the agent's reach (see taskpath.py).
    import taskpath
    taskpath.hide(root)
    print(f'{task} workspace ready at {root}')
