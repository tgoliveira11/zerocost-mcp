#!/usr/bin/env python3
"""Check discovery artifact structure; does not test product implementation."""
from pathlib import Path
import csv, re, json, subprocess, graphlib
root=Path(__file__).resolve().parents[1]
tracked=subprocess.check_output(['git','ls-files','-z'],cwd=root).decode().split('\0')
paths={root/f for f in tracked if f}
for path in paths:
    assert path.resolve()==path and path.is_file(), path
targets=paths | {parent for path in paths for parent in path.parents if parent.is_relative_to(root)}
rows=list(csv.DictReader((root/'planning/TRACEABILITY.csv').open()))
ids={r['requirement_id'] for r in rows}
assert len(ids)==len(rows), 'duplicate requirement IDs'
assert len({r['acceptance_test_id'] for r in rows})==len(rows), 'duplicate acceptance IDs'
assert {r['release'] for r in rows}=={'0.1','0.2','0.3','0.4','0.5','0.6','1.0'}
backlog=(root/'planning/BACKLOG.md').read_text()
for row in rows:
    assert '### '+row['requirement_id']+' —' in backlog
    assert row['acceptance_test_id'] in backlog
    assert (root/'agents'/f"{row['owner_role']}.md").is_file(), row
    for dep in row['dependencies'].split(','):
        assert dep=='G0' or dep in ids, (row,dep)
    status=row['status']
    assert status in {'PROPOSED','LOCAL_TESTED','DEMO_TESTED','BLOCKED','ACCEPTED'},row
    section=backlog.split('### '+row['requirement_id']+' —',1)[1].split('### ',1)[0]
    assert '**Status:** '+status in section and row['acceptance_test_id'] in section,row
    if status=='PROPOSED':
        assert row['evidence']=='NOT_EXECUTED',row
    else:
        evidence=root/row['evidence']
        assert evidence in paths and row['requirement_id'] in evidence.read_text(),row
        assert '## '+row['release']+'.' in (root/'CHANGELOG.md').read_text(),row
graph={r['requirement_id']:r['dependencies'].split(',') for r in rows}
assert len(ids)==53 and 'MON-08' in ids
assert set(graphlib.TopologicalSorter(graph).static_order())==ids | {'G0'}
def ancestors(key):
    return {key}.union(*(ancestors(x) for x in graph.get(key,[])))
assert ids <= ancestors('REL-09')
for path in (root/f for f in tracked if f.endswith('.json')):
    json.loads(path.read_text())
for path in (root/f for f in tracked if f.endswith('.md')):
    for target in re.findall(r'\[[^\]]+\]\(([^ )]+)\)',path.read_text()):
        if target.startswith(('http:', 'https:', '#', 'mailto:')): continue
        assert (path.parent/target.split('#')[0]).resolve() in targets, (path,target)
print(f'PASS: {len(rows)} requirements / {len(ids)} unique IDs / 7 roadmap releases; owner roles, dependencies, acceptance IDs, JSON parsing and relative Markdown links checked.')
print('No implementation, independent agent review, provider fact validation or deployment was tested.')
