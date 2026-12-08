"""Check the release manifest and the signed remote descriptor without a runtime download."""
import base64
import configparser
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest

spec = importlib.util.spec_from_file_location('flatpak_release', 'packaging/flatpak-release.py')
release = importlib.util.module_from_spec(spec)
spec.loader.exec_module(release)


class FlatpakReleaseTests(unittest.TestCase):
    def test_manifest_builds_the_checked_out_release(self):
        with tempfile.TemporaryDirectory() as directory:
            output = Path(directory) / 'manifest.json'
            release.manifest('source', output)
            data = json.loads(output.read_text())
            self.assertEqual(data['runtime'], 'org.gnome.Platform')
            self.assertEqual(data['sdk'], 'org.gnome.Sdk')
            self.assertEqual(data['modules'][-1]['sources'],
                             [{'type': 'dir', 'path': 'source', 'skip': ['.git']}])
            self.assertIn('--share=network', data['finish-args'])

    def test_site_embeds_the_public_key_and_preserves_repository_path(self):
        with tempfile.TemporaryDirectory() as directory:
            key = Path(directory) / 'public.gpg'
            key.write_bytes(b'public-key-test')
            site = Path(directory) / 'site'
            release.site(site, 'https://example.github.io/foliate-shelf/repo/', key)
            config = configparser.ConfigParser()
            config.read(site / 'foliate-shelf.flatpakrepo')
            self.assertEqual(config['Flatpak Repo']['Url'],
                             'https://example.github.io/foliate-shelf/repo/')
            self.assertEqual(base64.b64decode(config['Flatpak Repo']['GPGKey']),
                             key.read_bytes())
            self.assertIn('https://example.github.io/foliate-shelf/foliate-shelf.flatpakrepo',
                          (site / 'index.html').read_text())
            self.assertTrue((site / '.nojekyll').is_file())


if __name__ == '__main__':
    unittest.main()
