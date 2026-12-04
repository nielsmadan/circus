#!/usr/bin/env python3
import argparse
from contextlib import ExitStack, closing, contextmanager
import hashlib
from html import escape
from http.client import HTTPConnection, HTTPException
import json
import os
from pathlib import Path
import shutil
import signal
import socket
import stat
import subprocess
import time
from uuid import uuid4

DESIGN = Path(__file__).resolve().parent
REPO = DESIGN.parents[1]
VIEWPORTS = ((1440, 960), (900, 560))
THEMES = ('dark', 'light')
SELECTED_ROWS = {'visual': 'claude-code:s0', 'synthetic': 'claude-code:s1856'}
ROW_COUNT = 2000
LATENCY_MS = 150
INBOX_IMAGES = tuple(f'{w}-{h}-{theme}.png' for w, h in VIEWPORTS for theme in THEMES)
PNG_SIGNATURE = b'\x89PNG\r\n\x1a\n'
PROXY_ENV = {'HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'NO_PROXY'}
TRANSCRIPT = '[aria-label="Transcript"]'
READY = f'''document.querySelector({json.dumps(TRANSCRIPT + ' pre')}) &&
  document.body.innerText.includes('FAKE') &&
  !document.body.innerText.includes('Cached · refreshing') &&
  !document.body.innerText.includes('Scanning…')'''
GEOMETRY = '''({viewport: [innerWidth, innerHeight],
  scheme: matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light',
  clock: new Date().toISOString(),
  timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  pageWidth: document.documentElement.scrollWidth,
  queueWidth: document.querySelector('[role="listbox"]').getBoundingClientRect().width,
  readerWidth: document.querySelector('[aria-label="Reading pane"]').getBoundingClientRect().width,
  heading: document.querySelector('[aria-label="Reading pane"] h2').textContent,
  selected_id: document.getElementById(document.querySelector('[role="listbox"]')
    .getAttribute('aria-activedescendant'))?.dataset.rowId ?? null,
  dialog: document.querySelector('[role="dialog"]')?.getAttribute('aria-labelledby') ?? null})'''


def browser(session, *args):
    env = {
        key: value for key, value in os.environ.items()
        if not key.startswith('AGENT_BROWSER_') and key.upper() not in PROXY_ENV
    }
    env['TZ'] = 'Europe/Berlin'
    result = subprocess.run(
        [
            'agent-browser', '--config', str(DESIGN / 'browser.json'), '--session', session,
            '--no-auto-connect', '--allowed-domains', '127.0.0.1', '--json', *args,
        ],
        env=env,
        cwd=REPO,
        capture_output=True,
        text=True,
        timeout=40,
    )
    if result.returncode:
        raise RuntimeError(f'{args}: {result.stderr}\n{result.stdout}')
    payload = json.loads(result.stdout)
    if not payload.get('success'):
        raise RuntimeError(f'{args}: {payload}')
    return payload['data']


def local_ready(port):
    with closing(HTTPConnection('127.0.0.1', port, timeout=1)) as connection:
        connection.request('GET', '/')
        with connection.getresponse() as response:
            return response.status == 200


@contextmanager
def serve(output, fixture):
    with socket.socket() as sock:
        sock.bind(('127.0.0.1', 0))
        port = sock.getsockname()[1]
    url = f'http://127.0.0.1:{port}/'
    env = {key: value for key, value in os.environ.items() if not key.startswith('VITE_FAKE_')}
    env.update(
        VITE_FAKE_FIXTURE=fixture, VITE_FAKE_ROWS=str(ROW_COUNT),
        VITE_FAKE_LATENCY_MS=str(LATENCY_MS),
    )
    log_path = output / 'vite.log'
    with log_path.open('w') as log:
        server = subprocess.Popen(
            ['pnpm', 'dev:fake', '--host', '127.0.0.1', '--port', str(port), '--strictPort'],
            env=env, cwd=REPO, stdout=log, stderr=subprocess.STDOUT, start_new_session=True,
        )
        try:
            deadline = time.monotonic() + 30
            while time.monotonic() < deadline and server.poll() is None:
                try:
                    if url in log_path.read_text() and local_ready(port) and server.poll() is None:
                        break
                except (HTTPException, OSError):
                    pass
                time.sleep(0.1)
            else:
                raise RuntimeError(f'Fake Vite server did not start. See {log.name}.')
            yield url
        finally:
            try:
                os.killpg(server.pid, signal.SIGTERM)
                server.wait(timeout=5)
            except ProcessLookupError:
                server.wait(timeout=5)
            except subprocess.TimeoutExpired:
                os.killpg(server.pid, signal.SIGKILL)
                server.wait(timeout=5)


def grab(session, output, name, title, selected_id):
    browser(
        session, 'eval',
        'document.fonts.ready.then(() => new Promise(resolve => '
        'requestAnimationFrame(() => requestAnimationFrame(resolve))))',
    )
    image = output / f'{name}.png'
    browser(session, 'screenshot', str(image))
    snapshot = browser(session, 'snapshot')
    (output / f'{name}.json').write_text(json.dumps(snapshot, indent=2) + '\n')
    geometry = browser(session, 'eval', GEOMETRY)['result']
    if geometry['selected_id'] != selected_id:
        raise RuntimeError(f'{name}: expected session {selected_id}, got {geometry["selected_id"]}')
    if geometry['pageWidth'] != geometry['viewport'][0] or geometry['queueWidth'] < 280:
        raise RuntimeError(f'Workspace width check failed: {geometry}')
    print(title, flush=True)
    return {
        'title': title,
        'image': image.name,
        'sha256': hashlib.sha256(image.read_bytes()).hexdigest(),
        **geometry,
    }


def capture(session, url, output, fixture):
    selected_id = SELECTED_ROWS[fixture]
    row = f'[data-row-id="{selected_id}"]'
    browser(session, '--init-script', str(DESIGN / 'clock.js'), 'open', url)
    scenes = []
    for (width, height) in VIEWPORTS:
        for theme in THEMES:
            browser(session, 'set', 'viewport', str(width), str(height))
            browser(session, 'set', 'media', theme)
            browser(session, 'reload')
            browser(session, 'wait', row)
            browser(session, 'click', row)
            browser(session, 'wait', '--fn', READY)
            browser(session, 'mouse', 'move', str(width - 1), str(height - 1))
            name = f'{width}-{height}-{theme}'
            label = f'{width} × {height}, {theme}'
            scenes.append(grab(session, output, name, f'Inbox · {label}', selected_id))
            if width < 1100:
                browser(session, 'find', 'role', 'button', 'click', '--name', 'Navigation', '--exact')
                browser(session, 'wait', '[role="dialog"][aria-modal="true"]')
                browser(session, 'mouse', 'move', str(width - 1), str(height - 1))
                scenes.append(grab(
                    session, output, f'{name}-drawer', f'Navigation · {label}', selected_id,
                ))
    return scenes


@contextmanager
def baseline_file(directory, name):
    fd = os.open(name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=directory)
    try:
        if not stat.S_ISREG(os.fstat(fd).st_mode):
            raise ValueError(f'{name} must be a regular file')
        with os.fdopen(fd, 'rb', closefd=False) as file:
            yield file
    finally:
        os.close(fd)


def validate_identity(manifest, selected_id):
    legacy = isinstance(manifest, list)
    if legacy:
        scenes = manifest
    else:
        scenes = manifest.get('scenes') if isinstance(manifest, dict) else None
    if not isinstance(scenes, list) or not all(isinstance(scene, dict) for scene in scenes):
        raise ValueError('manifest.json must describe the baseline scenes')
    for image in INBOX_IMAGES:
        matches = [
            scene for scene in scenes
            if scene.get('image') == image or (legacy and scene.get('image') == f'baseline/{image}')
        ]
        if len(matches) != 1:
            raise ValueError(f'manifest.json must describe exactly one {image} scene')
        selection = matches[0].get('selected') if legacy else [matches[0].get('selected_id')]
        if selection != [selected_id]:
            raise ValueError(f'manifest.json must identify session {selected_id} for {image}')


@contextmanager
def baseline_images(baseline, selected_id):
    directory = os.open(baseline, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    with ExitStack() as files:
        files.callback(os.close, directory)
        with baseline_file(directory, 'manifest.json') as file:
            validate_identity(json.load(file), selected_id)
        images = {}
        for name in INBOX_IMAGES:
            file = files.enter_context(baseline_file(directory, name))
            if file.read(len(PNG_SIGNATURE)) != PNG_SIGNATURE:
                raise ValueError(f'{name} must be a PNG')
            images[name] = file
        yield images


def copy_baseline(output, images):
    if not images:
        return
    (output / 'baseline').mkdir()
    for name, file in images.items():
        file.seek(0)
        with (output / 'baseline' / name).open('wb') as copy:
            shutil.copyfileobj(file, copy)


def gallery(output, scenes, before):
    description = f'Headless browser captures from {ROW_COUNT:,} synthetic sessions at {LATENCY_MS} ms API latency.'
    if before:
        description += ' Before and after use the same synthetic session.'
    items = []
    for scene in scenes:
        title, image = escape(scene['title']), scene['image']
        if image in before:
            comparison = f'<figure><img src="baseline/{image}" alt="Before, {title}"><figcaption>Before</figcaption></figure>'
        else:
            comparison = ''
        items.append(f'<section><h2>{title}</h2><div class="images">{comparison}'
                     f'<figure><img src="{image}" alt="{title}"><figcaption>Current</figcaption></figure></div></section>')
    (output / 'index.html').write_text('''<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Circus workspace captures</title>
<style>
  body { margin: 0 auto; max-width: 100rem; padding: 1.5rem; background: #edf2ee; color: #17241d; font: 1rem system-ui; }
  .images { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 28rem), 1fr)); gap: 1rem; }
  figure { margin: 0; }
  img { display: block; width: 100%; border: 1px solid #aebfb5; border-radius: .25rem; }
  figcaption { margin-top: .5rem; }
</style>
<h1>Circus workspace captures</h1>
''' + f'<p>{description}</p>\n' + '\n'.join(items) + '\n</html>\n')


def main():
    parser = argparse.ArgumentParser(description='Capture the fake Circus workspace in both sizes and themes.')
    parser.add_argument('output', type=Path, help='New gallery directory outside the checkout')
    parser.add_argument('--fixture', choices=SELECTED_ROWS, default='visual')
    parser.add_argument('--baseline', type=Path, help='Directory with before PNGs and a matching manifest')
    args = parser.parse_args()
    output = args.output.resolve()
    if output.is_relative_to(REPO):
        parser.error('the gallery must live outside the checkout')
    with ExitStack() as resources:
        images = {}
        if args.baseline is not None:
            try:
                images = resources.enter_context(
                    baseline_images(args.baseline, SELECTED_ROWS[args.fixture]),
                )
            except (OSError, ValueError) as error:
                parser.error(f'invalid baseline: {error}')
        output.mkdir(parents=True, exist_ok=False)
        copy_baseline(output, images)
    session = f'circus-design-{uuid4().hex[:12]}'
    with serve(output, args.fixture) as url:
        try:
            scenes = capture(session, url, output, args.fixture)
            errors = browser(session, 'errors')
        finally:
            browser(session, 'close')
    revision = subprocess.check_output(
        ['git', 'rev-parse', 'HEAD'], cwd=REPO, text=True, timeout=10,
    ).strip()
    dirty = bool(subprocess.check_output(
        ['git', 'status', '--porcelain', '--untracked-files=normal'], cwd=REPO, text=True, timeout=10,
    ).strip())
    manifest = {
        'revision': revision, 'dirty': dirty, 'fixture': args.fixture, 'rows': ROW_COUNT,
        'latency_ms': LATENCY_MS, 'scenes': scenes, 'browser_errors': errors,
    }
    (output / 'manifest.json').write_text(json.dumps(manifest, indent=2) + '\n')
    gallery(output, scenes, images.keys())
    print(output / 'index.html')


def terminate(signum, _frame):
    raise SystemExit(128 + signum)


if __name__ == '__main__':
    signal.signal(signal.SIGTERM, terminate)
    main()
