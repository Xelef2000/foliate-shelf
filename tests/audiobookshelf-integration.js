// Run through tests/test-audiobookshelf.py (local HTTP fixture).
import GLib from 'gi://GLib'
import Gio from 'gi://Gio'

const directory = GLib.getenv('ABS_TEST_DIRECTORY')
globalThis.pkg = { datapath: path => `${directory}/${path}`, userAgent: 'Foliate/test' }
const { getAudiobookshelf } = await import('../src/audiobookshelf.js')
const service = getAudiobookshelf()
const assert = (condition, message) => { if (!condition) throw new Error(message) }
const server = GLib.getenv('ABS_TEST_SERVER')
const account = await service.signIn(server, 'reader', 'password')
assert(service.accounts.length === 1, 'account saved')
assert(service.libraries().length === 1, 'podcasts excluded')
const library = service.libraries()[0]
const items = await service.items(account, library)
assert(items.length === 101, 'all pages loaded and audio excluded')
const [a, b] = await Promise.all([
    service.download(account, library, items[0]), service.download(account, library, items[0]),
])
assert(a.equal(b), 'concurrent downloads deduplicated')
assert(new TextDecoder().decode(a.load_contents(null)[1]) === 'ebook contents', 'file downloaded')
const key = service.binding(a)
assert(key, 'download is bound to remote item')
await service.download(account, library, items[0])
service.setDirectory(account, library, `${directory}/custom`)
const other = await service.download(account, library, items[1])
assert(other.get_path().startsWith(`${directory}/custom/`), 'custom per-library destination')
assert((await service.download(account, library, items[0])).equal(a), 'existing file retained')
const failing = { ...items[1], id: 'failing' }
let rejected = false
try { await service.download(account, library, failing) } catch { rejected = true }
assert(rejected, 'failed downloads are reported')
const incomplete = Gio.File.new_for_path(`${directory}/custom/failing-test.epub`)
assert(!incomplete.query_exists(null), 'failed download is not cached')
assert(!Gio.File.new_for_path(incomplete.get_path() + '.part').query_exists(null), 'partial file removed')
await service.download(account, library, failing)
let position = await service.sync(key)
assert(position.fraction === 0.25, 'server progress pulled')
service.queue(key, 'epubcfi(/6/4)', 0.5)
position = await service.sync(key)
assert(position.cfi === 'epubcfi(/6/4)', 'local progress pushed')
await service.request(account, '/test/remote', 'POST', { ebookLocation: 'epubcfi(/6/8)',
    ebookProgress: 0.75, lastUpdate: Date.now() + 10000 })
service.queue(key, 'epubcfi(/6/6)', 0.6)
position = await service.sync(key)
assert(position.fraction === 0.75, 'newer server progress wins conflict')
await service.request(account, '/test/fail', 'POST', {})
service.queue(key, 'epubcfi(/6/10)', 0.9)
try { await service.sync(key) } catch {}
const stateFile = Gio.File.new_for_path(`${directory}/audiobookshelf/state.json`)
const state = JSON.parse(new TextDecoder().decode(stateFile.load_contents(null)[1]))
assert(state.books[key].pending.fraction === 0.9, 'offline progress durable')
await service.request(account, '/test/recover', 'POST', {})
position = await service.sync(key)
assert(position.fraction === 0.9, 'offline progress retried')
// Keep-downloaded mode fetches new books and leaves cached files untouched.
await service.setDownloadAll(account, library, true)
const stats = () => service.request(account, '/test/stats', 'POST', {})
assert((await stats()).downloads === 102, 'initial library downloaded once')
const saved = JSON.parse(new TextDecoder().decode(stateFile.load_contents(null)[1]))
assert(saved.catalogs[`${account.id}|${library.id}`].downloadAll, 'automatic download preference persisted')
await service.checkDownloads()
assert((await stats()).downloads === 102, 'periodic checks skip existing downloads')
await service.request(account, '/test/new-book', 'POST', {})
await service.checkDownloads()
assert((await stats()).downloads === 103, 'periodic check downloads new arrivals')
service.setLibraryEnabled(account, library, false)
assert(service.libraries().length === 0, 'disabled libraries are hidden from catalogs')
assert(service.libraries({ includeDisabled: true }).length === 1, 'disabled libraries remain in account settings')
assert(service.libraryState(account, library).downloadAll, 'automatic download preference retained')
await service.refresh(account)
assert(service.libraries().length === 0, 'server refresh does not re-enable a disabled library')
await service.checkLibraryDownloads(account, library)
assert((await stats()).downloads === 103, 'disabled libraries stop automatic downloads')
const disabledState = JSON.parse(new TextDecoder().decode(stateFile.load_contents(null)[1]))
assert(disabledState.catalogs[`${account.id}|${library.id}`].enabled === false,
    'library visibility preference persisted')
assert(service.libraryEnabled({ id: 'another-account' }, library), 'visibility is scoped to the account')
service.setLibraryEnabled(account, library, true)
assert(service.libraries().length === 1 && a.query_exists(null), 're-enabling restores the library without removing books')
await service.setDownloadAll(account, library, false)
await service.request(account, '/test/new-book', 'POST', {})
await service.checkDownloads()
assert((await stats()).downloads === 103, 'disabled libraries are not downloaded')
const [cover, duplicateCover] = await Promise.all([
    service.cover(account, items[0]), service.cover(account, items[0]),
])
assert(cover.equal(duplicateCover), 'cover requests deduplicated')
await service.cover(account, items[0])
assert((await stats()).covers === 1, 'cover cache avoids network requests')
assert(await service.cover(account, { id: 'missing-cover' }) === null, 'missing covers have a fallback')
await service.cover(account, { id: 'missing-cover' })
assert((await stats()).covers === 2, 'missing cover is not repeatedly requested')
const credentials = Gio.File.new_for_path(`${directory}/audiobookshelf/credentials.json`)
assert((credentials.query_info('unix::mode', 0, null).get_attribute_uint32('unix::mode') & 0o777)
    === 0o600, 'credentials private')
if (GLib.getenv('ABS_TEST_UI')) {
    const Gtk = (await import('gi://Gtk?version=4.0')).default
    const Adw = (await import('gi://Adw?version=1')).default
    await import('gi://WebKit?version=6.0')
    Adw.init()
    const GdkPixbuf = (await import('gi://GdkPixbuf')).default
    assert(GdkPixbuf.Pixbuf.new_from_file(cover.get_path()).width === 1, 'cached cover decodes')
    await Promise.all(service.libraryState(account, library).items.map(item => service.cover(account, item)))
    pkg.datadir = directory
    pkg.datapath = path => `${directory}/${path}`
    pkg.cachepath = path => `${directory}/cache/${path}`
    pkg.configpath = path => `${directory}/config/${path}`
    pkg.moduleuri = path => Gio.File.new_for_uri(import.meta.url).get_parent()
        .get_parent().get_child(`src/${path}`).get_uri()
    pkg.modulepath = path => GLib.filename_from_uri(pkg.moduleuri(path))[0]
    const { BookData } = await import('../src/data.js')
    const locations = []
    let book
    const view = {
        init: async ({ lastLocation }) => locations.push(lastLocation),
        goTo: async cfi => { locations.push(cfi); book.saveProgress(cfi, 9, 10) },
        goToFraction: async fraction => locations.push(fraction),
    }
    book = new BookData('test-progress', new Set([view]))
    await book.prepareAudiobookshelf(a)
    await book.initView(view, true)
    assert(locations[0] === 'epubcfi(/6/10)', 'reader starts at remote CFI')
    book.saveProgress('epubcfi(/6/12)', 95, 100, 0.97)
    await book.syncAudiobookshelf()
    assert((await service.sync(key)).fraction === 0.97, 'renderer fraction preserved')
    await service.request(account, '/test/remote', 'POST', {
        ebookLocation: 'epubcfi(/6/14)', ebookProgress: 0.99, lastUpdate: Date.now() + 1000,
    })
    await book.syncAudiobookshelf()
    assert(locations.at(-1) === 'epubcfi(/6/14)', 'open reader follows remote changes')
    for (const fraction of [0.33, 0.66]) {
        await service.request(account, '/test/remote', 'POST', {
            ebookLocation: null, ebookProgress: fraction, lastUpdate: Date.now() + 1000,
        })
        await book.syncAudiobookshelf()
        assert(locations.at(-1) === fraction, 'percentage-only remote changes are followed')
    }
    book.close()
    const { Library } = await import('../src/library.js')
    const widget = new Library()
    service.setDirectory(account, library, `${directory}/${'long-download-folder/'.repeat(15)}`)
    const window = new Adw.Window({ content: widget, default_width: 800, default_height: 700 })
    window.present()
    widget.showCatalog(`audiobookshelf:${encodeURIComponent(account.id)}:${encodeURIComponent(library.id)}`)
    await widget._main_stack.visible_child.load(account, library)
    const [minimumWidth] = widget._main_stack.visible_child.measure(0, -1)
    assert(minimumWidth <= 600, `catalog header must fit modest windows, needs ${minimumWidth}px`)
    const { accountDialog } = await import('../src/audiobookshelf-view.js')
    let dialog
    window.actionDialog = () => {
        dialog = new Adw.Window({ transient_for: window, content: new Adw.ToolbarView() })
        return { window: dialog, button: new Gtk.Button() }
    }
    accountDialog(window)
    const findSwitch = widget => {
        if (widget instanceof Adw.SwitchRow) return widget
        for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) {
            const found = findSwitch(child)
            if (found) return found
        }
    }
    const toggle = findSwitch(dialog)
    assert(toggle?.active, 'account section shows an enabled library switch')
    toggle.active = false
    assert(service.libraries().length === 0, 'account switch hides the catalog')
    assert(widget._main_stack.visible_child === widget._library_toolbar_view,
        'disabling the current catalog returns to All Books')
    toggle.active = true
    assert(service.libraries().length === 1, 'account switch restores the catalog')
    dialog.destroy()
    dialog.run_dispose()
    const loop = new GLib.MainLoop(null, false)
    GLib.timeout_add(GLib.PRIORITY_DEFAULT, 300, () => {
        widget.shutdown()
        widget.shutdown() // Cleanup is safe to repeat.
        window.content = null
        widget.run_dispose()
        window.destroy()
        window.run_dispose()
        loop.quit()
        return GLib.SOURCE_REMOVE
    })
    loop.run()
    print('Audiobookshelf GTK catalog smoke check passed')
}
service.signOut(account.id)
assert(service.accounts.length === 0, 'sign out removes account')
print('Audiobookshelf integration checks passed')
