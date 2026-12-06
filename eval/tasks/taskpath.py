"""Where a task's answer key lives. make_task.py moves every `.task` directory out of the workspace into a
sibling tree `<workspace>.task/<relative dir>/`, so the agent under test cannot read prompts or expected
answers; verifiers find them here."""
import os, shutil

def hide(workspace):
    """Move every `.task` directory under `workspace` to `<workspace>.task/<its parent, relative>`."""
    workspace = os.path.abspath(workspace)
    for dirpath, dirnames, _ in os.walk(workspace):
        if '.task' in dirnames:
            rel = os.path.relpath(dirpath, workspace)
            target = os.path.join(workspace + '.task', '' if rel == '.' else rel)
            os.makedirs(target, exist_ok=True)
            for name in os.listdir(os.path.join(dirpath, '.task')):
                shutil.move(os.path.join(dirpath, '.task', name), os.path.join(target, name))
            os.rmdir(os.path.join(dirpath, '.task'))
            dirnames.remove('.task')

def task_path(root, *parts):
    """Path of a task file for the directory `root` (a workspace or a directory inside one)."""
    local = os.path.join(root, '.task', *parts)
    if os.path.exists(local): return local
    r, rel = os.path.abspath(root), ''
    while r != os.path.dirname(r):
        if os.path.isdir(r + '.task'): return os.path.join(r + '.task', rel, *parts)
        rel = os.path.join(os.path.basename(r), rel) if rel else os.path.basename(r)
        r = os.path.dirname(r)
    return local
