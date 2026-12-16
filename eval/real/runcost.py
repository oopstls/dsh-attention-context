#!/usr/bin/env python3
"""Tokens and cost of eval runs, from their session logs, priced for several providers.

  python3 runcost.py <run-dir>... [--turns A-B]

Counts every billed call the logs record: the main session's and subagent sessions' model requests
(assistant/message usage), the plugin's background calls (plugin:attention-context/aux-usage) and the
host's own compactions (compaction/summary usage). Uncached input is priced as a cache miss (a cache
write for Anthropic models), cached input as a cache read.
"""
import glob, json, os, subprocess, sys

# $/1M tokens: (uncached input, cached input, output). Qwen: CNY list price (Beijing, not tiered by
# length; help.aliyun.com/zh/model-studio/qwen4-35b-a3b, .../qwen3-8-flash) at 7.1 CNY/USD.
# deepseek-flash is also what OpenCode Go reports as list cost for deepseek-v4.1-flash.
CNY = 7.1
PRICES = {
    'deepseek-flash': (0.15, 0.003, 0.60),
    'qwen4-35b-a3b': (0.4 / CNY, 0.02 / CNY, 2.4 / CNY),
    'qwen3.8-flash': (0.8 / CNY, 0.1 / CNY, 2.7 / CNY),
    'sonnet-5.5': (2.5, 0.10, 10.0),
    'opus-5.5': (5.0, 0.20, 20.0),
}


def events(path):
    out = subprocess.run(['zstd', '-dc', path], capture_output=True).stdout.decode('utf8', 'replace')
    for line in out.splitlines():
        try:
            yield json.loads(line)
        except json.JSONDecodeError:
            continue


def usage_of_run(run, turns=None):
    tot = {'requests': 0, 'miss': 0, 'hit': 0, 'out': 0, 'aux_miss': 0, 'aux_hit': 0, 'aux_out': 0,
           'compactions': 0, 'peak': 0, 'model': None}
    for path in sorted(glob.glob(os.path.join(run, 'home/sessions/*/*/session.v4.jsonl.zstd'))):
        main = True
        turn = 0
        for d in events(path):
            t = d.get('type', '')
            data = d.get('data') or {}
            if t == 'session' and d.get('parentSession'):
                main = False
            if t == 'turn/start' and main:
                turn = data.get('turn', turn)
            if turns and main and not (turns[0] <= turn <= turns[1]):
                continue
            if t == 'assistant/message':
                u = data.get('usage') or {}
                tot['requests'] += 1
                tot['miss'] += u.get('inputTokens') or 0
                tot['hit'] += u.get('cacheReadTokens') or 0
                tot['out'] += u.get('outputTokens') or 0
                if main:
                    tot['peak'] = max(tot['peak'], (u.get('inputTokens') or 0) + (u.get('cacheReadTokens') or 0))
            elif t == 'request/context' and not tot['model']:
                tot['model'] = data.get('model')
            elif t == 'plugin:attention-context/aux-usage':
                tot['aux_miss'] += data.get('inputUncached', 0)
                tot['aux_hit'] += data.get('inputCached', 0)
                tot['aux_out'] += data.get('output', 0)
            elif t == 'compaction/summary':
                u = data.get('usage') or {}
                tot['compactions'] += 1
                tot['aux_miss'] += u.get('inputTokens') or 0
                tot['aux_hit'] += u.get('cacheReadTokens') or 0
                tot['aux_out'] += u.get('outputTokens') or 0
    return tot


def cost(t, price):
    m, h, o = price
    return ((t['miss'] + t['aux_miss']) * m + (t['hit'] + t['aux_hit']) * h + (t['out'] + t['aux_out']) * o) / 1e6


def main():
    args = sys.argv[1:]
    turns = None
    if '--turns' in args:
        i = args.index('--turns')
        a, b = args[i + 1].split('-')
        turns = (int(a), int(b))
        del args[i:i + 2]
    names = list(PRICES)
    print('| run | model | requests | input M (uncached / cached) | output M | background calls M in / out | compactions | peak K | '
          + ' | '.join(f'${n}' for n in names) + ' |')
    print('|' + '---|' * (7 + len(names)))
    for run in args:
        t = usage_of_run(run, turns)
        cin = t['miss'] + t['hit'] + t['aux_miss'] + t['aux_hit']
        print(f"| {os.path.basename(run.rstrip('/'))} | {t['model']} | {t['requests']} | {cin / 1e6:.1f} ({(t['miss'] + t['aux_miss']) / 1e6:.2f} / {(t['hit'] + t['aux_hit']) / 1e6:.1f}) "
              f"| {(t['out'] + t['aux_out']) / 1e6:.2f} | {(t['aux_miss'] + t['aux_hit']) / 1e6:.1f} / {t['aux_out'] / 1e6:.2f} | {t['compactions']} | {t['peak'] / 1e3:.0f} | "
              + ' | '.join(f'{cost(t, PRICES[n]):.2f}' for n in names) + ' |')


if __name__ == '__main__':
    main()
