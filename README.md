<img src="data/io.github.Xelef2000.FoliateShelf.svg" align="left" style="margin-right:8px">
<br><br>

# Foliate Shelf

A fork of [Foliate](https://github.com/johnfactotum/foliate) with Audiobookshelf
integration: browse ebook libraries, download books for offline reading, and sync
reading positions across devices.

- Sign in to one or more Audiobookshelf accounts and browse libraries as catalogs.
- Open books with automatic local downloads and choose a download folder per library.
- Keep whole libraries downloaded, including new arrivals checked every five minutes.
- Browse cached book covers and sync EPUB positions in both directions.

Download the latest [Foliate Shelf release](https://github.com/Xelef2000/foliate-shelf/releases).
The source archive includes `foliate-js`; GitHub's automatically generated source
archives omit submodule contents.

![Screenshot](data/screenshots/screenshot.png)

## Audiobookshelf

Choose **Audiobookshelf…** in the library sidebar and enter your server URL,
username, and password. URLs with a base path (for example,
`https://books.example.org/audiobookshelf`) are supported. Each book library
appears under Catalogs; podcasts are excluded and only items with a primary
ebook are shown. In **Audiobookshelf… → Accounts**, expand an account and toggle
individual libraries on or off. Disabled libraries disappear from catalogs and
pause automatic downloads; downloaded files, reading data, and the library's
download settings are retained. Re-enable a library to restore it. These choices
are saved locally and do not delete libraries or books from the server.

Audiobookshelf groups ebook and audiobook libraries under the
same library type, so audio-only libraries may appear as empty catalogs.

Click a book to download it into Foliate's application data directory and open
it directly. Subsequent opens use the saved file, including while offline.
Use **Download All** to save every ebook in the selected library, or the folder
button to choose that library's download destination. A new destination applies
to future downloads; existing files stay available at their original location.
**Download All** also enables automatic downloads for that library. Foliate checks
for new books on startup and every five minutes while the app is running, even
when you switch catalogs or open a book. The setting survives restarts. Existing
files are reused, and failed downloads are retried on the next check.
Click the active **Download All** button again to disable future checks and stop
the current batch after its current book finishes.

When your desktop icon theme is unavailable inside the Flatpak sandbox, Foliate
Shelf falls back to Adwaita so toolbar and catalog icons remain visible.

Catalogs show book covers, cached locally for offline browsing. Missing covers
use a placeholder; cover requests are limited to four at a time.

EPUB reading positions (CFI and percentage) sync on opening and every five
seconds while reading. Remote changes move an open reader to the new position.
Local changes are saved immediately and retried after a network failure,
including in the background while the application remains open. If both devices
changed a position offline, the newer timestamp wins; this assumes reasonably
synchronized device clocks. Audiobook playback positions are left untouched.
Percentage-only positions also work when the server has no CFI.

Sessions survive application restarts. Passwords are not saved; access tokens
are stored in a private file (mode 0600) in the Audiobookshelf application data
folder. Use HTTPS for remote servers. To remove a session or renew an expired
token, open **Audiobookshelf…** and sign out or sign in again. Downloaded books
and local reading data remain on disk after signing out.

Development checks:

```sh
npm test
npm run test:integration
npm run test:icons # requires a display
# Also exercise the GTK catalog and reader-position integration (requires a display):
ABS_TEST_UI=1 npm run test:integration
```

The integration test uses a disposable local HTTP server and temporary storage;
it does not require an Audiobookshelf account. The public demo at
<https://audiobooks.dev> can also be used with its published `demo` / `demo`
credentials; avoid changing shared users' progress when testing there.

## Installation

### Run Time Dependencies

- `gjs` (>= 1.82)
- `gtk4` (>= 4.12)
- `libadwaita` (>= 1.8; `gir1.2-adw-1` in Debian-based distros)
- `libsoup-3.0` (including its GObject introspection typelib)
- `webkitgtk-6.0` (`webkitgtk6.0` in Fedora; `gir1.2-webkit-6.0` in Debian-based distros)

#### Optional Dependencies

To enable auto-hyphenation, you will need to install hyphenation rules, e.g., `hyphen-en` for English, `hyphen-fr` for French, etc. (which strictly speaking are optional dependencies for WebkitGTK, not Foliate itself).

For text-to-speech support, install `speech-dispatcher` and output modules such as `espeak-ng`.

If installed, `tracker` (>= 3; `gir1.2-tracker-3.0` in Debian-based distros) and `tracker-miners` can be used to track the locations of files.

### Obtaining the Source

The repo uses git submodules. Before running or installing, make sure you clone the whole thing with `--recurse-submodules`:

```
git clone --recurse-submodules https://github.com/Xelef2000/foliate-shelf.git
```

Or download the `foliate-shelf-<version>.tar.xz` asset from the
[Releases](https://github.com/Xelef2000/foliate-shelf/releases) page.

### Run without Building or Installing

After cloning, run `cd foliate-shelf`. It's possible to run directly from the source tree without building or installing. Simply run

```
gjs -m src/main.js
```

This can be useful if you just want to quickly try out Foliate or test a change.

But note that this will run it without using GSettings, so settings will not be saved. To solve this, you can compile the schema by running

```
glib-compile-schemas data
```

Then you can set the schema directory when running the app:

```
GSETTINGS_SCHEMA_DIR=data gjs -m src/main.js
```

### Building and Installing from Source

The following dependencies are required for building, along with development
packages for the runtime libraries (including `gjs-1.0` for pkg-config):

- `meson` (>= 0.59)
- `pkg-config`
- `gettext`

To install, run the following commands:

```
meson setup build
sudo ninja -C build install
```

To uninstall, run

```
sudo ninja -C build uninstall
```

#### Installing to a Local Directory

By default Meson installs to `/usr/local`. You can install without root permissions by choosing a local prefix, such as `$PWD/run`:

```
meson setup build --prefix $PWD/run
ninja -C build install
```

You can then run it with

```
GSETTINGS_SCHEMA_DIR=run/share/glib-2.0/schemas ./run/bin/foliate-shelf
```

### Flatpak

Foliate Shelf provides signed Flatpaks for **x86_64** and **ARM64 (aarch64)**.
Add the update repository once, then install:

```sh
flatpak remote-add --user --if-not-exists flathub https://dl.flathub.org/repo/flathub.flatpakrepo
flatpak remote-add --user --if-not-exists foliate-shelf https://xelef2000.github.io/foliate-shelf/foliate-shelf.flatpakrepo
flatpak install --user foliate-shelf io.github.Xelef2000.FoliateShelf
flatpak run io.github.Xelef2000.FoliateShelf
```

Your software manager or `flatpak update` installs subsequent releases from this
repository. The GNOME runtime comes from Flathub. You can also download the
architecture-specific `.flatpak` bundle from [Releases](https://github.com/Xelef2000/foliate-shelf/releases)
and install it with `flatpak install --user ./foliate-shelf-<tag>-<arch>.flatpak`.
Bundles include the repository URL and public signing key for future updates.

Foliate Shelf uses the application ID `io.github.Xelef2000.FoliateShelf` and
can be installed alongside upstream Foliate. Its installed command is
`foliate-shelf`, and settings, reading data, and Audiobookshelf accounts are
stored separately under the new ID. Existing data under the former ID is left
in place; it is not automatically imported from upstream Foliate.

Release v3.3.1 used the former ID `com.github.johnfactotum.Foliate`. Starting with v3.3.2, Foliate Shelf uses the new ID; already published v3.3.1
bundles retain their original identity. Install v3.3.2 using the commands above
rather than reinstalling the old application.

#### Publishing Flatpaks

The **Release Flatpaks** GitHub Actions workflow runs when a release is published.
It builds the release tag and its submodules on native x86_64 and ARM64 runners,
attaches signed bundles and `Flatpak-SHA256SUMS` to that release, and publishes the
latest stable release as an OSTree repository through GitHub Pages. Prereleases
and manual rebuilds of older releases receive bundles without replacing the
stable update repository. Rerun an existing release through **Actions → Release
Flatpaks → Run workflow**, supplying its tag.

GitHub Pages must use **GitHub Actions** as its build source. The private signing
key is stored in the repository's `FLATPAK_GPG_PRIVATE_KEY` Actions secret. Its
public key is committed at `packaging/flatpak-signing-key.asc`. Keep that secret
when changing workflow settings; replacing the key requires an explicit trust
migration for existing installations. Signing keys are imported only in the
publishing job and removed from the runner afterward.

The published repository contains the current stable builds for both
architectures, without bundled runtime dependencies or accumulated old versions.
This keeps it small enough for [GitHub Pages limits](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits).
GitHub Releases retains the standalone bundles for older releases.

To build locally with Flatpak Builder, use
`io.github.Xelef2000.FoliateShelf.json`. The release workflow replaces its Git
source with the checked-out release directory to avoid building a moving branch.

### Snap

The original Foliate is available on the [Snap Store](https://snapcraft.io/foliate). To install:

```
sudo snap install foliate
```

## Screenshots

![Dark mode](data/screenshots/dark.png)

![Wikipedia lookup](data/screenshots/lookup.png)

![Book metadata](data/screenshots/about.png)

![Annotations](data/screenshots/annotations.png)

![Popup footnote](data/screenshots/footnote.png)

![Vertical writing](data/screenshots/vertical.png)

## License

This program is free software: you can redistribute it and/or modify it under the terms of the [GNU General Public License](https://www.gnu.org/licenses/gpl.html) as published by the Free Software Foundation, either version 3 of the License, or (at your option) any later version.

The following JavaScript libraries are bundled in this software:

- [foliate-js](https://github.com/johnfactotum/foliate-js), which is MIT licensed.
- [zip.js](https://github.com/gildas-lormeau/zip.js), which is licensed under the BSD-3-Clause license.
- [fflate](https://github.com/101arrowz/fflate), which is MIT licensed.
- [PDF.js](https://github.com/mozilla/pdf.js), which is licensed under Apache License 2.0.

---

<a href="https://www.buymeacoffee.com/johnfactotum" target="_blank"><img src="https://cdn.buymeacoffee.com/buttons/v2/default-yellow.png" alt="Buy Me A Coffee" style="height: 60px !important;width: 217px !important;" ></a>
