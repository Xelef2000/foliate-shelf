"""Check the release manifest and the signed remote descriptor without a runtime download."""
import base64
import configparser
import importlib.util
import json
import shutil
from pathlib import Path
import tempfile
import unittest
import xml.etree.ElementTree as ET

spec = importlib.util.spec_from_file_location('flatpak_release', 'packaging/flatpak-release.py')
release = importlib.util.module_from_spec(spec)
spec.loader.exec_module(release)


class FlatpakReleaseTests(unittest.TestCase):
    def test_manifest_builds_the_checked_out_release(self):
        with tempfile.TemporaryDirectory() as directory:
            output = Path(directory) / 'manifest.json'
            source = Path(directory) / 'source'
            source.mkdir()
            shutil.copy('io.github.Xelef2000.FoliateShelf.json', source)
            release.manifest(str(source), output)
            data = json.loads(output.read_text())
            self.assertEqual(data['app-id'], 'io.github.Xelef2000.FoliateShelf')
            self.assertEqual(data['command'], 'foliate-shelf')
            self.assertEqual(data['runtime'], 'org.gnome.Platform')
            self.assertEqual(data['sdk'], 'org.gnome.Sdk')
            self.assertEqual(data['modules'][-1]['sources'],
                             [{'type': 'dir', 'path': str(source), 'skip': ['.git']}])
            self.assertIn('--share=network', data['finish-args'])

    def test_application_identity_is_consistent(self):
        app_id = 'io.github.Xelef2000.FoliateShelf'
        resource_path = '/io/github/Xelef2000/FoliateShelf'
        schema = ET.parse(f'data/{app_id}.gschema.xml').getroot()
        self.assertEqual(schema.attrib['gettext-domain'], app_id)
        for entry in schema.findall('schema'):
            self.assertTrue(entry.attrib['id'].startswith(app_id))
            self.assertTrue(entry.attrib['path'].startswith(resource_path + '/'))
        resource = ET.parse('src/gresource.xml').getroot().find('gresource')
        self.assertEqual(resource.attrib['prefix'], resource_path)
        desktop = Path(f'data/{app_id}.desktop.in').read_text()
        self.assertIn('Name=Foliate Shelf', desktop)
        self.assertIn('Exec=foliate-shelf %U', desktop)
        self.assertIn(f'Icon={app_id}', desktop)
        info = ET.parse(f'data/{app_id}.metainfo.xml.in').getroot()
        self.assertEqual(info.findtext('id'), app_id)
        self.assertEqual(info.findtext('name'), 'Foliate Shelf')
        for suffix in ['.svg', '-symbolic.svg']:
            self.assertTrue(Path(f'data/{app_id}{suffix}').is_file())
        self.assertIn(f"name: '{app_id}'", Path('src/main.js').read_text())
        self.assertIn("output: 'foliate-shelf'", Path('src/meson.build').read_text())

    def test_old_release_keeps_its_original_identity(self):
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory)
            old = json.loads(Path('io.github.Xelef2000.FoliateShelf.json').read_text())
            old['app-id'] = 'com.github.johnfactotum.Foliate'
            old['command'] = 'foliate'
            (source / 'com.github.johnfactotum.Foliate.json').write_text(json.dumps(old))
            output = source / 'manifest.json'
            release.manifest(str(source), output)
            self.assertEqual(json.loads(output.read_text())['app-id'], old['app-id'])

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
