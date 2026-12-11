#!/usr/bin/env python3
import argparse
import json
from pathlib import Path
import subprocess
import sys

DESIGN = Path(__file__).resolve().parent
REPO = DESIGN.parents[1]
CATALOG = REPO / 'design' / 'catalog.json'
INDEX = REPO / 'storybook-static' / 'index.json'
LOCAL_BASE = 'http://127.0.0.1:6006'
STATUSES = ('covered', 'partial', 'uncovered')


def load_catalog(path):
    return json.loads(Path(path).read_text())


def load_story_ids(path):
    entries = json.loads(Path(path).read_text())['entries']
    return {key for key, entry in entries.items() if entry.get('type') == 'story'}


def problems(catalog, story_ids, exists):
    surfaces = catalog['surfaces']
    ids = [surface['id'] for surface in surfaces]
    found = [f'duplicate surface id {id_}' for id_ in sorted({i for i in ids if ids.count(i) > 1})]
    for surface in surfaces:
        id_, status, stories = surface['id'], surface['status'], surface['stories']
        if status not in STATUSES:
            found.append(f'{id_}: unknown status {status!r}')
        if status != 'covered' and not surface.get('reason'):
            found.append(f'{id_}: {status} needs a reason')
        if status != 'uncovered' and not stories:
            found.append(f'{id_}: {status} lists no stories')
        found += [f'{id_}: missing source {source}' for source in surface['sources'] if not exists(source)]
        found += [f'{id_}: no story {story}' for story in stories if story not in story_ids]
    listed = {story for surface in surfaces for story in surface['stories']}
    found += [f'story {story} belongs to no surface' for story in sorted(story_ids - listed)]
    return found


def story_url(base, story):
    return f'{base.rstrip("/")}/?path=/story/{story}'


def find_surface(catalog, id_):
    return next((surface for surface in catalog['surfaces'] if surface['id'] == id_), None)


def describe(surface, base):
    lines = [f'{surface["id"]} ({surface["status"]}): {surface["title"]}']
    if surface.get('reason'):
        lines.append(f'  gap: {surface["reason"]}')
    lines += [f'  source {source}' for source in surface['sources']]
    lines += [f'  story  {story_url(base, story)}' for story in surface['stories']]
    return lines


def main():
    parser = argparse.ArgumentParser(description='Query and check the Circus design catalog.')
    parser.add_argument('--catalog', type=Path, default=CATALOG)
    commands = parser.add_subparsers(dest='command', required=True)
    listing = commands.add_parser('list', help='surfaces with status and story count')
    listing.add_argument('--status', choices=STATUSES)
    show = commands.add_parser('show', help='sources and story links for one surface')
    show.add_argument('id')
    show.add_argument('--base', default=LOCAL_BASE, help='Storybook URL (default: local dev server)')
    history = commands.add_parser('history', help='commits that edited a surface\'s sources')
    history.add_argument('id')
    history.add_argument('revisions', nargs='?', default='HEAD')
    check = commands.add_parser('check', help='validate the catalog against a built Storybook')
    check.add_argument('--index', type=Path, default=INDEX)
    args = parser.parse_args()
    catalog = load_catalog(args.catalog)

    if args.command == 'list':
        for surface in catalog['surfaces']:
            if args.status in (None, surface['status']):
                print(f'{surface["id"]:<28} {surface["status"]:<10} {len(surface["stories"]):>2}  {surface["title"]}')
        return 0
    if args.command == 'check':
        if not args.index.exists():
            parser.error(f'{args.index} not found; run pnpm build-storybook first')
        found = problems(catalog, load_story_ids(args.index), lambda path: (REPO / path).exists())
        print('\n'.join(found) if found else f'{len(catalog["surfaces"])} surfaces resolve')
        return 1 if found else 0
    surface = find_surface(catalog, args.id)
    if surface is None:
        parser.error(f'no surface {args.id}')
    if args.command == 'show':
        print('\n'.join(describe(surface, args.base)))
        return 0
    return subprocess.run(
        ['git', 'log', '--format=%H %ad %s', '--date=short', args.revisions, '--', *surface['sources']],
        cwd=REPO,
        check=False,
    ).returncode


if __name__ == '__main__':
    sys.exit(main())
