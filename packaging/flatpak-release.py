"""Prepare a release manifest and a GitHub Pages Flatpak repository landing page."""
import base64
import html
import json
from pathlib import Path
import sys


def manifest(source, output):
    source_path = Path(source)
    manifests = [source_path / 'io.github.Xelef2000.FoliateShelf.json',
                 source_path / 'com.github.johnfactotum.Foliate.json']
    manifest_path = next((path for path in manifests if path.is_file()), None)
    if manifest_path is None:
        raise FileNotFoundError('The release source does not contain a Flatpak manifest')
    data = json.loads(manifest_path.read_text())
    data['runtime'] = 'org.gnome.Platform'
    data['modules'][-1]['sources'] = [{'type': 'dir', 'path': source, 'skip': ['.git']}]
    Path(output).write_text(json.dumps(data, indent=2) + '\n')


def site(directory, repository_url, public_key, app_id='io.github.Xelef2000.FoliateShelf'):
    destination = Path(directory)
    destination.mkdir(parents=True, exist_ok=True)
    key = base64.b64encode(Path(public_key).read_bytes()).decode('ascii')
    config = ('[Flatpak Repo]\nTitle=Foliate Shelf\n'
              f'Url={repository_url}\n'
              'Homepage=https://github.com/Xelef2000/foliate-shelf\n'
              'Comment=Foliate with Audiobookshelf integration\n'
              'DefaultBranch=stable\n'
              f'GPGKey={key}\n')
    (destination / 'foliate-shelf.flatpakrepo').write_text(config)
    (destination / 'index.html').write_text(f'''<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>Foliate Shelf Flatpak repository</title>
<style>body{{font:18px system-ui;max-width:52rem;margin:4rem auto;padding:0 1rem;line-height:1.6}}
pre{{overflow:auto;background:#eee;padding:1rem}}a{{color:#1261a0}}</style>
<h1>Foliate Shelf</h1>
<p>A Foliate fork with Audiobookshelf catalogs, offline downloads, and reading progress sync.</p>
<p><a href="foliate-shelf.flatpakrepo">Add the signed Flatpak repository</a> for x86_64 and ARM64.</p>
<pre>flatpak remote-add --user --if-not-exists flathub https://dl.flathub.org/repo/flathub.flatpakrepo
flatpak remote-add --user --if-not-exists foliate-shelf {html.escape(repository_url.removesuffix('repo/'))}foliate-shelf.flatpakrepo
flatpak install --user foliate-shelf {html.escape(app_id)}</pre>
<p>Updates are available through your software manager or <code>flatpak update</code>.</p>
<p>Application ID: <code>{html.escape(app_id)}</code>. New releases use a separate identity from upstream Foliate.</p>
<p><a href="https://github.com/Xelef2000/foliate-shelf/releases">Release notes and standalone bundles</a></p>
</html>''')
    (destination / '.nojekyll').touch()


if __name__ == '__main__':
    if len(sys.argv) == 4 and sys.argv[1] == 'manifest':
        manifest(*sys.argv[2:])
    elif len(sys.argv) in (5, 6) and sys.argv[1] == 'site':
        site(*sys.argv[2:])
    else:
        raise SystemExit('Usage: flatpak-release.py manifest SOURCE OUTPUT | site DIR REPO_URL PUBLIC_KEY [APP_ID]')
