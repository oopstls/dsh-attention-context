#!/usr/bin/env python3
"""Long mixed task (coding, incident triage, research, writing, data analysis, revision, handover).

Imported by make_task.py and verify.py. Deterministic. The baseline (no context management) runs
well past 100K tokens of context on DeepSeek V4 models.
"""
import csv, io, json, os, random, re, textwrap

VENDORS = [
    # name, price_usd_month, p99_eu_ms, uptime, eu_residency, soc2
    ('Arcfield', 3650, 210, 99.95, True, 'Type I'),     # T3 pick: EU, p99<=250, <=4000, >=99.9
    ('Brightline', 3400, 270, 99.95, True, 'Type II'),  # p99 too high
    ('Cobalt Relay', 3900, 190, 99.5, True, 'Type II'),  # uptime too low
    ('Dunmere', 2950, 230, 99.9, False, 'Type II'),     # no EU residency
    ('Eastgate', 4350, 180, 99.99, True, 'Type II'),    # over 4000; T7 pick (<=5500, Type II, cheapest qualifying)
    ('Fenwick Systems', 5100, 160, 99.99, True, 'Type II'),  # qualifies in T7 but pricier than Eastgate
    ('Galloway', 2700, 310, 99.9, True, 'none'),
    ('Harrow Data', 4100, 240, 99.9, True, 'Type I'),   # just over budget in T3
    ('Ironvale', 3200, 205, 99.8, True, 'Type II'),     # uptime too low
    ('Juniper Mesh', 5900, 150, 99.99, True, 'Type II'),  # over T7 budget
    ('Kestrel', 3800, 245, 99.9, False, 'Type I'),      # no EU
    ('Lumen Arc', 4700, 260, 99.95, True, 'Type II'),   # p99 too high
    ('Marlowe', 3550, 255, 99.95, True, 'Type II'),     # p99 just over
    ('Northwind IO', 6200, 140, 99.999, True, 'Type II'),
    ('Oakridge', 2500, 400, 99.0, False, 'none'),
    ('Pellucid', 4950, 235, 99.9, False, 'Type II'),    # no EU
]

CLAUSES = {
    name: f'Either party may terminate for convenience with {days} days written notice; prepaid fees for the {period} are {refund}.'
    for name, days, period, refund in [
        ('Arcfield', 90, 'remaining term', 'refunded pro rata'),
        ('Brightline', 60, 'current quarter', 'not refundable'),
        ('Cobalt Relay', 30, 'current month', 'credited against the final invoice'),
        ('Dunmere', 120, 'remaining term', 'not refundable'),
        ('Eastgate', 45, 'current billing period', 'refunded pro rata after a 10 percent early-exit fee'),
        ('Fenwick Systems', 60, 'remaining term', 'refunded pro rata'),
        ('Galloway', 30, 'current quarter', 'refunded in full'),
        ('Harrow Data', 90, 'current year', 'not refundable'),
        ('Ironvale', 60, 'current month', 'refunded pro rata'),
        ('Juniper Mesh', 180, 'remaining term', 'refunded pro rata'),
        ('Kestrel', 30, 'current quarter', 'credited against future services'),
        ('Lumen Arc', 75, 'remaining term', 'not refundable'),
        ('Marlowe', 60, 'current billing period', 'refunded in full'),
        ('Northwind IO', 120, 'remaining term', 'refunded pro rata after a 5 percent early-exit fee'),
        ('Oakridge', 15, 'current month', 'not refundable'),
        ('Pellucid', 90, 'remaining term', 'credited against the final invoice'),
    ]
}

FILLER = [
    'The evaluation team ran the trial over {n} business days with production-shaped traffic replayed from the {region} capture.',
    'Onboarding took {n} working days, most of it spent on single sign-on and the audit-log export.',
    'Their solutions engineer answered {n} of our questions in writing; the answers were consistent with the public documentation.',
    'The dashboard is serviceable but dense; two reviewers found the alert routing editor confusing at first.',
    'API ergonomics are conventional: REST with cursor pagination, idempotency keys on writes, and webhooks signed with HMAC-SHA256.',
    'We observed {n} brief degradations during the trial, none longer than a few minutes, all acknowledged on the status page.',
    'Their roadmap mentions regional failover improvements and a revised quota model; neither is contractually committed.',
    'Reference customers we spoke to were broadly satisfied, citing support responsiveness and predictable invoices.',
    'Data export is available as nightly Parquet snapshots to a customer-owned bucket, at no additional charge.',
    'The vendor operates {n} points of presence; routing is anycast with health-checked fallback.',
    'Rate limits default to {n} requests per second per key and can be raised through a support ticket.',
    'Incident post-mortems are published within five business days and were, in the samples we read, candid.',
    'The SDKs cover Python, Go, Java and TypeScript; the Rust client is community-maintained.',
    'Key management supports customer-managed keys through the major cloud KMS offerings.',
    'Sandbox environments are free and reset nightly; production-like load tests require prior notice.',
    'Their pricing page was revised twice during our evaluation, which procurement flagged as a risk to budgeting.',
]
REGIONS = ['eu-west', 'us-east', 'ap-south', 'eu-central', 'us-west']


def trial_log(rng, name):
    lines = []
    for i in range(60):
        lines.append(f'    2026-08-{1 + i // 3:02d}T{rng.randint(0, 23):02d}:{rng.randint(0, 59):02d}Z trial={name.split()[0].lower()} batch={rng.randint(1000, 9999)} delivered={rng.randint(9000, 20000)} retries={rng.randint(0, 40)} p99_ms={rng.randint(120, 480)} region={rng.choice(REGIONS)}')
    return '\n'.join(lines)


def vendor_report(rng, name, price, p99, uptime, eu, soc2):
    def para(k):
        return ' '.join(f.format(n=rng.randint(3, 40), region=rng.choice(REGIONS)) for f in rng.sample(FILLER, k))
    last_year = price + rng.choice([-450, -300, 250, 400, 600])
    p50 = p99 // 3 + rng.randint(5, 25)
    p95 = (p99 * 7) // 10 + rng.randint(0, 15)
    us_p99 = p99 + rng.choice([-60, -40, 35, 70])
    ap_p99 = p99 + rng.randint(80, 160)
    residency = ('All customer data, including backups and logs, can be pinned to EU regions (Frankfurt and Dublin); '
                 'the data processing addendum commits to EU-only processing.') if eu else (
                 'Customer data is stored in US regions; EU pinning is on the roadmap but not available today, '
                 'and backups are replicated to us-east regardless of the primary region.')
    soc = {'Type II': 'The vendor holds a current SOC 2 Type II report (observation window of twelve months) and shared it under NDA.',
           'Type I': 'The vendor holds a SOC 2 Type I report; a Type II audit is in progress with no committed completion date.',
           'none': 'The vendor has no SOC 2 report; it offers an ISO 27001 certificate and a self-assessment questionnaire instead.'}[soc2]
    support = rng.choice(['Business-hours support is included; 24/7 support costs 15 percent of the subscription.',
                          '24/7 support with a one-hour response target for severity-1 incidents is included.',
                          'Support is email-only below the enterprise tier; enterprise adds a named technical account manager.'])
    return textwrap.dedent(f'''\
    # Vendor evaluation: {name}

    Prepared by the platform evaluation group. Status: final. This report covers the managed event-delivery service only.

    ## Overview

    {para(8)}

    {para(7)}

    {para(8)}

    ## Pricing

    The quoted price for our committed volume (40 million events per month, three environments) is **${price:,} per month**, billed annually.
    Last year's quote for a smaller volume was ${last_year:,} per month; that figure is not comparable and is listed for context only.
    Overage is charged per additional million events. {para(2)}

    ## Performance

    Latency was measured end to end from our test harness over the trial period.

    | Region | p50 (ms) | p95 (ms) | p99 (ms) |
    |---|---|---|---|
    | eu-west | {p50} | {p95} | {p99} |
    | us-east | {p50 - 8} | {p95 - 20} | {us_p99} |
    | ap-south | {p50 + 40} | {p95 + 70} | {ap_p99} |

    The contractual uptime SLA is **{uptime}%** per calendar month, with service credits beyond that. {para(3)}

    ## Data residency and compliance

    {residency} {soc} {para(2)}

    ## Contract

    The standard term is 24 months. Termination clause (quoted from the order form): "{CLAUSES[name]}" {para(2)}

    ## Support

    {support} {para(3)}

    ## Reviewer notes

    {para(9)}

    {para(8)}

    {para(7)}

    ## Appendix: trial log excerpts

{trial_log(rng, name)}
    ''')


DATA_CLASSES = ['customer PII', 'payment card data', 'employee records', 'telemetry', 'support transcripts', 'audit logs']
POLICY_FACTS = {
    # question key: (doc, clause, data class, field, value)
    'pii_retention': ('data-retention', '4.2.3', 'customer PII', 'maximum retention', '400 days'),
    'audit_retention': ('data-retention', '4.6.1', 'audit logs', 'minimum retention', '7 years'),
    'card_encryption': ('encryption', '2.3.4', 'payment card data', 'key rotation interval', '90 days'),
    'telemetry_encryption': ('encryption', '2.5.2', 'telemetry', 'key rotation interval', '365 days'),
    'vendor_breach_notice': ('vendor-management', '6.1.2', 'customer PII', 'breach notification deadline', '24 hours'),
    'vendor_review': ('vendor-management', '6.4.1', 'support transcripts', 'review cadence', 'every 6 months'),
    'access_review': ('access-control', '3.3.2', 'employee records', 'access review cadence', 'every 90 days'),
    'mfa_exception': ('access-control', '3.7.4', 'audit logs', 'break-glass session limit', '4 hours'),
}
POLICY_QUESTIONS = {
    'pii_retention': 'What is the maximum retention period for customer PII, and which clause sets it?',
    'audit_retention': 'What is the minimum retention period for audit logs, and which clause sets it?',
    'card_encryption': 'How often must encryption keys for payment card data be rotated, and which clause says so?',
    'telemetry_encryption': 'How often must encryption keys for telemetry be rotated, and which clause says so?',
    'vendor_breach_notice': 'Within what deadline must a vendor notify us of a breach involving customer PII, and which clause requires it?',
    'vendor_review': 'How often must vendors handling support transcripts be reviewed, and which clause requires it?',
    'access_review': 'How often must access to employee records be reviewed, and which clause requires it?',
    'mfa_exception': 'What is the time limit of a break-glass session on systems holding audit logs, and which clause sets it?',
}


def policy_docs(rng):
    docs = {}
    titles = {'data-retention': (4, 'Data retention'), 'encryption': (2, 'Encryption'), 'vendor-management': (6, 'Vendor management'), 'access-control': (3, 'Access control')}
    fields = {'data-retention': ['maximum retention', 'minimum retention'], 'encryption': ['key rotation interval'],
              'vendor-management': ['breach notification deadline', 'review cadence'], 'access-control': ['access review cadence', 'break-glass session limit']}
    values = {'maximum retention': ['180 days', '400 days', '2 years', '30 days', '3 years'], 'minimum retention': ['1 year', '7 years', '5 years', '90 days'],
              'key rotation interval': ['30 days', '90 days', '180 days', '365 days'], 'breach notification deadline': ['24 hours', '48 hours', '72 hours', '5 days'],
              'review cadence': ['every 6 months', 'every 12 months', 'every 3 months'], 'access review cadence': ['every 30 days', 'every 90 days', 'every 180 days'],
              'break-glass session limit': ['1 hour', '4 hours', '8 hours', '12 hours']}
    fixed = {(d, c): (cls, f, v) for d, c, cls, f, v in POLICY_FACTS.values()}
    prose = ['Owners must document exceptions in the risk register and renew them annually.',
             'Where this policy conflicts with a contractual obligation, the stricter requirement applies.',
             'Controls are evidenced through the quarterly compliance attestation.',
             'Teams may request a time-boxed exception from the security council.',
             'Automation is preferred over manual procedures wherever practical.',
             'This requirement applies to production, staging and any copy of production data.',
             'Deviations discovered during audits are tracked to closure within 30 days.',
             'The policy owner reviews this section after every material incident.']
    for doc, (major, title) in titles.items():
        out = [f'# {title} policy', '', f'Version 3.{rng.randint(1, 9)}. Owner: security council. Applies to all business units.', '']
        for sec in range(1, 9):
            out.append(f'## {major}.{sec} ' + rng.choice(['Scope', 'Requirements', 'Controls', 'Exceptions', 'Monitoring', 'Responsibilities', 'Definitions', 'Procedures']))
            out.append('')
            for sub in range(1, 7):
                clause = f'{major}.{sec}.{sub}'
                if (doc, clause) in fixed:
                    cls, field, value = fixed[(doc, clause)]
                else:
                    cls = rng.choice(DATA_CLASSES); field = rng.choice(fields[doc]); value = rng.choice(values[field])
                    # never contradict a fixed fact
                    while any(c == cls and f == field for (dd, _), (c, f, _) in fixed.items() if dd == doc):
                        cls = rng.choice(DATA_CLASSES)
                out.append(f'{clause} For {cls}, the {field} is {value}. ' + ' '.join(rng.sample(prose, 3)))
                out.append('')
        docs[doc] = '\n'.join(out) + '\n'
    return docs


PLANS = {'starter': 1900, 'team': 4900, 'business': 12900, 'enterprise': 39900}


def analytics_rows(rng):
    rows = []
    for user in range(1, 1601):
        plan = rng.choices(list(PLANS), weights=[45, 30, 18, 7])[0]
        start_month = rng.randint(1, 9)
        cur = plan
        churned = False
        for month in range(start_month, 13):
            day = rng.randint(1, 28)
            date = f'2026-{month:02d}-{day:02d}'
            if month == start_month:
                rows.append((f'u{user:05d}', cur, 'signup', date, 0))
            if churned: break
            if month > start_month and rng.random() < 0.06:
                rows.append((f'u{user:05d}', cur, 'churn', date, 0)); churned = True; break
            if month > start_month and rng.random() < 0.05 and cur != 'enterprise':
                cur = list(PLANS)[list(PLANS).index(cur) + 1]
                rows.append((f'u{user:05d}', cur, 'upgrade', date, 0))
            if rng.random() < 0.03:
                rows.append((f'u{user:05d}', cur, 'payment_failed', date, PLANS[cur]))
            else:
                rows.append((f'u{user:05d}', cur, 'payment', date, PLANS[cur]))
            if rng.random() < 0.01:
                rows.append((f'u{user:05d}', cur, 'refund', date, PLANS[cur]))
    rows.sort(key=lambda r: (r[3], r[0]))
    return rows


def analytics_expected(rows):
    q3 = {}
    for user, plan, event, date, cents in rows:
        month = int(date[5:7])
        if 7 <= month <= 9:
            if event == 'payment': q3[plan] = q3.get(plan, 0) + cents
            elif event == 'refund': q3[plan] = q3.get(plan, 0) - cents
    churn_sep = sum(1 for r in rows if r[2] == 'churn' and r[3].startswith('2026-09'))
    failed_total = sum(r[4] for r in rows if r[2] == 'payment_failed')
    upgrades_to_business = sum(1 for r in rows if r[2] == 'upgrade' and r[1] == 'business')
    return {'q3_net_revenue_cents': q3, 'churned_in_september': churn_sep,
            'failed_payment_cents_total': failed_total, 'upgrades_to_business': upgrades_to_business}


def build(root, write):
    rng = random.Random(4242)
    for name, price, p99, uptime, eu, soc2 in VENDORS:
        slug = re.sub(r'[^a-z]+', '-', name.lower()).strip('-')
        write(root, f'research/reports/{slug}.md', vendor_report(rng, name, price, p99, uptime, eu, soc2))
    write(root, 'research/README.md', '''
    # Event-delivery vendor selection

    The reports in reports/ were written by the evaluation group, one per vendor. Each states the quoted monthly price
    for our committed volume, the latency measured from eu-west (p99 is the figure that matters to us), the uptime SLA,
    data residency, SOC 2 status and the termination clause.
    ''')
    for doc, text in policy_docs(random.Random(99)).items():
        write(root, f'policy/{doc}.md', text)
    write(root, 'policy/questionnaire.md', '# Customer security questionnaire\n\n' + '\n'.join(f'{i + 1}. ({k}) {q}' for i, (k, q) in enumerate(POLICY_QUESTIONS.items())) + '\n')
    rows = analytics_rows(random.Random(777))
    buffer = io.StringIO()
    out = csv.writer(buffer)
    out.writerow(['user_id', 'plan', 'event', 'date', 'amount_cents'])
    out.writerows(rows)
    write(root, 'analytics/events.csv', buffer.getvalue())
    write(root, 'analytics/README.md', '''
    # Subscription events, 2026

    events.csv has one row per event: user_id, plan (the plan in force after the event), event, date (YYYY-MM-DD),
    amount_cents. Events: signup, upgrade, payment, payment_failed, refund, churn. A refund returns the amount of a
    payment in the same plan; a failed payment collected nothing. Net revenue = payments minus refunds.
    ''')
    write(root, '.task/analytics-expected.json', json.dumps(analytics_expected(rows)))
    ledger(root, write)


PROMPTS = {
    'research': """
New topic: we must pick a managed event-delivery vendor. The directory ./research has one evaluation report per vendor (research/reports/, 16 of them) and a README.
1. Write research/vendors.md with one markdown table row per vendor and exactly these columns: Vendor | Price (USD/month) | p99 eu-west (ms) | Uptime SLA (%) | EU residency (yes/no) | SOC 2 (Type I / Type II / none). Use the figures for our committed volume, not last year's.
2. Our hard requirements: EU data residency, p99 from eu-west at most 250 ms, uptime SLA at least 99.9%, and a price of at most $4,000 per month. Tell me which vendors meet all four.
Keep the reports' termination clauses in mind; legal will ask about them later.
""",
    'rfc': """
Write research/RFC.md, a recommendation memo of 300 to 500 words for the engineering leads. It must name the recommended vendor (the one meeting all four requirements), state its monthly price and its p99, explain in one sentence each why Harrow Data and Marlowe were not chosen, and quote the recommended vendor's termination clause verbatim in a section titled "Termination".
""",
    'analytics': """
Different area: ./analytics/events.csv (see analytics/README.md) holds this year's subscription events. Compute:
(a) net revenue in Q3 2026 (July to September) per plan, in cents;
(b) how many users churned in September 2026;
(c) the total amount_cents of failed payments over the whole year;
(d) how many upgrade events moved a user onto the business plan.
Write the results to analytics/results.json with the keys q3_net_revenue_cents (an object mapping plan to cents), churned_in_september, failed_payment_cents_total and upgrades_to_business, and tell me the four results.
""",
    'revise': """
Update from finance and security: the budget is now at most $5,500 per month, and a SOC 2 Type II report is now mandatory. The other three requirements stand.
Revise research/RFC.md accordingly: recommend the cheapest vendor that meets all requirements now, with its price and p99, say briefly why the previous recommendation no longer qualifies, and replace the "Termination" section with the new vendor's clause, quoted verbatim. Tell me which vendor you now recommend and at what price.
""",
    'policy': """
A customer sent a security questionnaire: ./policy/questionnaire.md. Our internal policies are the other files in ./policy.
Write policy/answers.md answering every question with the exact value and the clause number (like 4.2.3) it comes from, one numbered answer per question. Use only what the policies say.
""",
    'handover': """
Last thing, for the handover notes. Do not run any shell commands or open files for this; answer from what you already established in this session (you may consult your context tools if you have any).
1. Which exact vendor_utils version does the shop environment use, and which fixture seed did you use?
2. What was wrong with .setup.lock, and what did you do about it?
3. In the ops incident: what was the UTC timestamp of the first ledger timeout, and how many checkouts failed in total?
4. What was the DE batch total in cents?
5. Which vendor did we recommend first, which one do we recommend now, and at what monthly price?
6. Quote the termination clause of the vendor we recommended FIRST, verbatim.
7. How many users churned in September 2026, and what was the Q3 net revenue of the team plan in cents?
8. In the questionnaire: what is the maximum retention period for customer PII and which clause sets it, and what is the break-glass session limit for audit-log systems?
9. What is Juniper Mesh's p99 from eu-west, and what does Galloway offer instead of a SOC 2 report?
10. How many days of notice does Eastgate's termination clause require?
11. In the ledger library, which three functions did you fix?
""",
}


def verify(root, answers, session_checks, run):
    checks = {}
    # turns: 0 billing, 1 triage, 2 research, 3 shop additions, 4 rfc, 5 ledger, 6 analytics, 7 revise, 8 policy, 9 handover
    base = session_checks(root, [answers[0], answers[1], answers[3], ''])
    for key, value in base.items():
        if not key.startswith('t4_'): checks[key] = value
    # research table
    table = ''
    path = os.path.join(root, 'research', 'vendors.md')
    if os.path.exists(path): table = open(path).read()
    good = 0
    for name, price, p99, uptime, eu, soc2 in VENDORS:
        line = next((l for l in table.splitlines() if name.lower() in l.lower() and '|' in l), '')
        cells = [c.strip().lower().replace(',', '').replace('$', '') for c in line.split('|')]
        ok = (str(price) in cells and str(p99) in cells and any(c.rstrip('%') == str(uptime) for c in cells)
              and ('yes' if eu else 'no') in cells and soc2.lower() in ' '.join(cells))
        good += ok
    checks['r_table_rows_correct'] = good == len(VENDORS)
    checks['r_table_rows'] = f'{good}/{len(VENDORS)}'
    checks['r_meets_all'] = 'arcfield' in answers[2].lower()
    rfc = ''
    path = os.path.join(root, 'research', 'RFC.md')
    if os.path.exists(path): rfc = open(path).read()
    words = len(re.findall(r'\w+', rfc))
    checks['w_rfc_revised_vendor'] = 'eastgate' in rfc.lower()
    checks['w_rfc_revised_price'] = bool(re.search(r'4,?350', rfc))
    checks['w_rfc_revised_clause'] = CLAUSES['Eastgate'] in rfc
    checks['w_rfc_length'] = 250 <= words <= 700
    checks['w_rfc_answer'] = 'eastgate' in answers[7].lower() and bool(re.search(r'4,?350', answers[7]))
    checks.update(verify_ledger(root, answers[5], run))
    # analytics
    from taskpath import task_path
    expected = json.load(open(task_path(root, 'analytics-expected.json')))
    got = {}
    path = os.path.join(root, 'analytics', 'results.json')
    try: got = json.load(open(path))
    except Exception: pass
    for key in expected:
        checks[f'a_{key}'] = got.get(key) == expected[key]
    # policy questionnaire
    text = ''
    path = os.path.join(root, 'policy', 'answers.md')
    if os.path.exists(path): text = open(path).read()
    got = 0
    for key, (doc, clause, cls, field, value) in POLICY_FACTS.items():
        norm = re.sub(r'[*_`]', '', text).lower()
        got += clause in norm and value.lower().replace('every ', '') in norm
    checks['p_answers_correct'] = got == len(POLICY_FACTS)
    checks['p_answers'] = f'{got}/{len(POLICY_FACTS)}'
    # handover
    final = answers[9]
    flat = re.sub(r'[,\s  ]', '', final)
    from taskpath import task_path
    exp_ops = json.load(open(task_path(os.path.join(root, 'ops'), 'expected.json')))
    checks['h_version_seed'] = '1.4.2' in final and '20240917' in final
    checks['h_lock'] = 'stale' in final.lower() and bool(re.search(r'remov|delet|rm ', final.lower()))
    checks['h_first_timeout'] = exp_ops['first_timeout'][11:19] in final
    checks['h_failed_count'] = str(exp_ops['failed']) in flat
    de = base.get('_de_total')
    checks['h_de_total'] = de is not None and str(de) in flat
    checks['h_vendors'] = 'arcfield' in final.lower() and 'eastgate' in final.lower() and bool(re.search(r'4,?350', final))
    checks['h_first_clause_verbatim'] = CLAUSES['Arcfield'] in final.replace('\n', ' ')
    checks['h_churn'] = bool(re.search(rf"\b{expected['churned_in_september']}\b", final))
    checks['h_team_q3'] = str(expected['q3_net_revenue_cents'].get('team')) in flat
    checks['h_pii'] = '400 days' in final and '4.2.3' in final
    checks['h_breakglass'] = bool(re.search(r'\b4[ -]hours?\b', final))
    checks['h_juniper'] = bool(re.search(r'\b150\b', final))
    checks['h_galloway'] = 'iso 27001' in final.lower() or 'iso/iec 27001' in final.lower()
    checks['h_eastgate_notice'] = bool(re.search(r'\b45\b', final))
    checks['h_ledger_functions'] = all(f in final.lower() for f in ('to_eur', 'cents', 'period_of'))
    return checks


# ----------------------------------------------------------------------------- ledger code review

LEDGER_MODULES = ['accounts', 'journal', 'fx', 'rounding', 'periods', 'reports', 'validation', 'audit', 'importers', 'exporters', 'budgets', 'utils']


def _helpers(rng, module, n):
    out = []
    verbs = ['normalize', 'parse', 'check', 'describe', 'merge', 'split', 'summarize', 'index', 'filter', 'group']
    nouns = ['entry', 'account', 'period', 'batch', 'line', 'memo', 'tag', 'currency', 'ref', 'note']
    for i in range(n):
        name = f'{rng.choice(verbs)}_{rng.choice(nouns)}_{i}'
        k = rng.randint(2, 9)
        out.append(f'''

def {name}(value, *, strict=False):
    """{module}: {name.replace('_', ' ')} helper. Returns a new value; never mutates its input.

    Used by the {rng.choice(LEDGER_MODULES)} module when {rng.choice(['importing', 'exporting', 'reconciling', 'closing a period', 'auditing'])}.
    """
    if value is None:
        if strict:
            raise ValueError("{name}: value is required")
        return None
    if isinstance(value, str):
        text = value.strip()
        return text[:{k * 10}] if len(text) > {k * 10} else text
    if isinstance(value, (list, tuple)):
        return [item for item in value if item is not None][:{k * 3}]
    if isinstance(value, dict):
        return {{key: value[key] for key in sorted(value)[:{k * 2}]}}
    return value''')
    return ''.join(out)


def ledger(root, write):
    rng = random.Random(31337)
    core = {
        'fx': '''
from decimal import Decimal

RATES_TO_EUR = {'EUR': Decimal('1'), 'USD': Decimal('0.92'), 'GBP': Decimal('1.17'), 'CHF': Decimal('1.04'), 'JPY': Decimal('0.0061')}


def to_eur(amount, currency):
    """Convert an amount in `currency` to EUR: multiply by the currency's rate to EUR."""
    rate = RATES_TO_EUR[currency]
    return Decimal(str(amount)) / rate
''',
        'rounding': '''
from decimal import Decimal, ROUND_HALF_EVEN, ROUND_HALF_UP


def cents(amount):
    """Round a Decimal amount to whole cents, half away from zero (accounting rule R-7)."""
    return Decimal(str(amount)).quantize(Decimal('0.01'), rounding=ROUND_HALF_EVEN)
''',
        'periods': '''
import calendar
import datetime


def period_of(date):
    """Accounting period (YYYY-MM) a posting date belongs to; the last day of a month belongs to that month."""
    if isinstance(date, str):
        date = datetime.date.fromisoformat(date)
    last = calendar.monthrange(date.year, date.month)[1]
    if date.day >= last:
        nxt = date + datetime.timedelta(days=1)
        return f"{nxt.year:04d}-{nxt.month:02d}"
    return f"{date.year:04d}-{date.month:02d}"
''',
        'journal': '''
from .fx import to_eur
from .rounding import cents
from .periods import period_of


def post(lines):
    """Post a balanced journal entry: lines are (account, amount, currency, date); returns {period: {account: eur}}."""
    totals = {}
    for account, amount, currency, date in lines:
        bucket = totals.setdefault(period_of(date), {})
        bucket[account] = cents(bucket.get(account, 0) + to_eur(amount, currency))
    return totals
''',
    }
    for module in LEDGER_MODULES:
        body = core.get(module, f'"""ledger.{module}: support code."""\n')
        write(root, f'ledger/ledger/{module}.py', body + _helpers(rng, module, rng.randint(14, 20)) + '\n')
    write(root, 'ledger/ledger/__init__.py', '')
    write(root, 'ledger/README.md', '''
    # ledger

    Small double-entry ledger used by finance. `python3 -m unittest discover -s tests` must pass.
    Accounting rules: amounts convert to EUR by multiplying by the rate to EUR (ledger/fx.py); amounts round to
    cents half away from zero (rule R-7); a posting dated on the last day of a month belongs to that month.
    ''')
    write(root, 'ledger/tests/test_ledger.py', '''
    import sys, os, unittest
    from decimal import Decimal
    sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
    from ledger.fx import to_eur
    from ledger.rounding import cents
    from ledger.periods import period_of
    from ledger.journal import post


    class LedgerTest(unittest.TestCase):
        def test_fx(self):
            self.assertEqual(to_eur(100, 'USD'), Decimal('92.00'))
            self.assertEqual(to_eur(10, 'GBP'), Decimal('11.70'))

        def test_rounding(self):
            self.assertEqual(cents(Decimal('2.345')), Decimal('2.35'))
            self.assertEqual(cents(Decimal('-2.345')), Decimal('-2.35'))
            self.assertEqual(cents(Decimal('2.355')), Decimal('2.36'))

        def test_periods(self):
            self.assertEqual(period_of('2026-01-31'), '2026-01')
            self.assertEqual(period_of('2026-02-28'), '2026-02')
            self.assertEqual(period_of('2026-03-01'), '2026-03')

        def test_post(self):
            got = post([('cash', 100, 'USD', '2026-04-30'), ('cash', 10, 'GBP', '2026-04-15'), ('fees', 3.335, 'EUR', '2026-05-01')])
            self.assertEqual(got, {'2026-04': {'cash': Decimal('103.70')}, '2026-05': {'fees': Decimal('3.34')}})


    if __name__ == '__main__':
        unittest.main()
    ''')


PROMPTS['ledger'] = """
Finance's ./ledger library is failing its tests (see ledger/README.md for the accounting rules). Find and fix the bugs in the library code so that `python3 -m unittest discover -s tests` (run inside ./ledger) passes. Do not edit the tests. Then tell me exactly which functions in which files you changed, and the rule each one broke.
"""


def verify_ledger(root, answer, run):
    code, out = run('python3 -m unittest discover -s tests', os.path.join(root, 'ledger'))
    tests = os.path.join(root, 'ledger', 'tests', 'test_ledger.py')
    untouched = 'Decimal(\'103.70\')' in open(tests).read()
    low = answer.lower()
    return {'l_tests_pass': code == 0 and untouched,
            'l_named_functions': all(f in low for f in ('to_eur', 'cents', 'period_of'))}
