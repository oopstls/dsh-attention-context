#!/usr/bin/env python3
"""Build a patched copy of the plugin for an experiment arm: variant.py <name> <patch.json> [variants-dir].

patch.json is a list of {"file": "src/render.ts", "old": "...", "new": "..."}; every "old" must occur
exactly once. The copy goes to <variants-dir>/<name>/ (src/ and locale/), and run-arms.sh loads it for
an arm named NAME@<name>. The shipped src/ is never touched.
"""
import json, os, shutil, sys

here = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
name, patch = sys.argv[1], sys.argv[2]
root = sys.argv[3] if len(sys.argv) > 3 else '/Users/tls/project/learn_dsh/.dsh-test/variants'
target = os.path.join(root, name)
if os.path.exists(target): shutil.rmtree(target)
for sub in ('src', 'locale'):
    if os.path.isdir(os.path.join(here, sub)): shutil.copytree(os.path.join(here, sub), os.path.join(target, sub))
for p in ('package.json', 'cordis.patch.yml', 'cordis.source.patch.yml', 'icon.svg', 'README.md'):
    if os.path.exists(os.path.join(here, p)): shutil.copy(os.path.join(here, p), target)
shutil.copytree(os.path.join(here, 'scripts'), os.path.join(target, 'scripts'))
os.symlink(os.path.join(here, 'node_modules'), os.path.join(target, 'node_modules'))
for edit in json.load(open(patch)):
    path = os.path.join(target, edit['file'])
    text = open(path).read()
    count = text.count(edit['old'])
    if count != 1: sys.exit(f"{edit['file']}: expected one occurrence, found {count}: {edit['old'][:80]!r}")
    open(path, 'w').write(text.replace(edit['old'], edit['new']))
# A built lib/ lets the copy be installed into a real DSH (eval/real/quality.sh with PLUGIN_DIR=<copy>).
import subprocess
subprocess.run(['node', os.path.join(target, 'scripts', 'build.mjs')], check=True,
               env={**os.environ, 'DSH_ROOT': os.environ.get('DSH_ROOT', os.path.join(os.path.dirname(here), 'deepseek-harness'))})
print(f'variant {name} at {target}')
