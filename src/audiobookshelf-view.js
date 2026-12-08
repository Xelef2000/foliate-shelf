import Gtk from 'gi://Gtk'
import Adw from 'gi://Adw'
import GObject from 'gi://GObject'
import GdkPixbuf from 'gi://GdkPixbuf'
import Pango from 'gi://Pango'
import { gettext as _ } from 'gettext'
import { getAudiobookshelf } from './audiobookshelf.js'

export const accountDialog = root => {
    const service = getAudiobookshelf()
    const { window, button } = root.actionDialog()
    window.title = _('Audiobookshelf')
    button.label = _('Sign In')
    const page = new Adw.PreferencesPage()
    const group = new Adw.PreferencesGroup({ title: _('Sign In to Audiobookshelf') })
    const server = new Adw.EntryRow({ title: _('Server URL'),
        input_purpose: Gtk.InputPurpose.URL })
    const username = new Adw.EntryRow({ title: _('Username') })
    const password = new Adw.PasswordEntryRow({ title: _('Password') })
    const status = new Gtk.Label({ wrap: true, selectable: true })
    for (const row of [server, username, password]) group.add(row)
    page.add(group)
    const info = new Adw.PreferencesGroup({
        description: _('Libraries appear as catalogs. Books download automatically when opened.'),
    })
    info.add(status)
    page.add(info)
    if (service.accounts.length) {
        const accounts = new Adw.PreferencesGroup({ title: _('Accounts') })
        for (const account of service.accounts) {
            const row = new Adw.ExpanderRow({ title: account.username, subtitle: account.server,
                use_markup: false, expanded: true })
            const remove = new Gtk.Button({ label: _('Sign Out'), valign: Gtk.Align.CENTER })
            remove.connect('clicked', () => {
                service.signOut(account.id)
                accounts.remove(row)
            })
            row.add_suffix(remove)
            for (const library of service.libraries({ includeDisabled: true })
                .filter(library => library.account.id === account.id)) {
                const toggle = new Adw.SwitchRow({ title: library.name,
                    subtitle: _('Show in catalogs and allow automatic downloads'),
                    use_markup: false, active: service.libraryEnabled(account, library) })
                toggle.connect('notify::active', () =>
                    service.setLibraryEnabled(account, library, toggle.active))
                row.add_row(toggle)
            }
            accounts.add(row)
        }
        page.add(accounts)
    }
    button.connect('clicked', async () => {
        button.sensitive = false
        status.label = _('Signing in…')
        try {
            await service.signIn(server.text, username.text, password.text)
            password.text = ''
            window.close()
        } catch (error) { status.label = error.message }
        finally { button.sensitive = true }
    })
    window.content.content = page
    window.show()
    server.grab_focus()
}

export const AudiobookshelfView = GObject.registerClass({
    GTypeName: 'FoliateAudiobookshelfView',
}, class extends Gtk.Box {
    #service = getAudiobookshelf()
    #generation = 0
    #coverGeneration = 0
    #unsubscribe
    #account
    #library
    #items = []
    #list = new Gtk.ListBox({ selection_mode: Gtk.SelectionMode.NONE })
    #status = new Gtk.Label({ wrap: true, margin_top: 12, margin_bottom: 12 })
    #search = new Gtk.SearchEntry({ placeholder_text: _('Search library…'),
        margin_start: 12, margin_end: 12, margin_bottom: 12 })
    #title = new Gtk.Label({ ellipsize: Pango.EllipsizeMode.END,
        max_width_chars: 24, single_line_mode: true })
    #all = new Gtk.ToggleButton({ label: _('Download All'),
        tooltip_text: _('Keep this library downloaded; check for new books every five minutes') })
    constructor(params) {
        super(params)
        this.#title.add_css_class('title')
        const header = new Adw.HeaderBar({ title_widget: this.#title })
        const sidebar = new Gtk.Button({ icon_name: 'sidebar-show-symbolic',
            tooltip_text: _('Sidebar') })
        sidebar.connect('clicked', () => this.showSidebar?.())
        header.pack_start(sidebar)
        const refresh = new Gtk.Button({ icon_name: 'view-refresh-symbolic',
            tooltip_text: _('Refresh') })
        refresh.connect('clicked', () => this.load(this.#account, this.#library))
        const directory = new Gtk.Button({ icon_name: 'folder-open-symbolic',
            tooltip_text: _('Change Download Folder') })
        directory.connect('clicked', () => {
            const account = this.#account, library = this.#library
            new Gtk.FileDialog({ title: _('Download Folder') })
                .select_folder(this.root, null, (dialog, result) => {
                    try {
                        const path = dialog.select_folder_finish(result).get_path()
                        if (!path) throw new Error(_('Choose a local folder'))
                        this.#service.setDirectory(account, library, path)
                        if (this.#library === library) this.#updateDirectory()
                    } catch (error) {
                        if (!(error instanceof Gtk.DialogError)) this.#status.label = error.message
                    }
                })
        })
        header.pack_end(this.#all)
        header.pack_end(directory)
        header.pack_end(refresh)
        const toolbar = new Adw.ToolbarView({ vexpand: true, hexpand: true })
        toolbar.add_top_bar(header)
        this.append(toolbar)
        const box = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL })
        box.append(this.#search)
        box.append(this.#status)
        box.append(this.#list)
        toolbar.content = new Gtk.ScrolledWindow({ child: box, vexpand: true })
        this.#search.connect('search-changed', () => this.#render())
        this.#all.connect('clicked', () => {
            this.#service.setDownloadAll(this.#account, this.#library, this.#all.active)
                .catch(error => this.#status.label = error.message)
        })
        this.#unsubscribe = this.#service.onLibraryChange((account, library) => {
            if (account.id !== this.#account?.id || library.id !== this.#library?.id) return
            this.#updateDownloads()
            const items = this.#service.libraryState(account, library).items
            if (items !== this.#items) {
                this.#items = items
                this.#render()
            }
        })

    }
    shutdown() {
        this.#generation++
        this.#coverGeneration++
        this.#unsubscribe?.()
        this.#unsubscribe = null
    }
    #updateDirectory() {
        this.#title.tooltip_text = this.#service.directory(this.#account, this.#library)
    }
    async load(account, library) {
        if (!account || !library) return
        const generation = ++this.#generation
        this.#account = account
        this.#library = library
        this.#updateDownloads()
        this.#title.label = library.name
        this.#updateDirectory()
        this.#items = this.#service.libraryState(account, library).items
        this.#search.text = ''
        this.#render()
        this.#status.label = _('Loading…')
        try {
            const items = await this.#service.items(account, library)
            if (generation !== this.#generation) return
            this.#items = items
            this.#status.label = items.length ? '' : _('No ebooks in this library')
            if (this.#all.active) this.#updateDownloads()
            this.#render()
        } catch (error) {
            if (generation === this.#generation)
                this.#status.label = `${error.message}\n${_('Showing cached books')}`
        }
    }
    #render() {
        const generation = ++this.#coverGeneration
        this.#list.remove_all()
        const query = this.#search.text.toLowerCase()
        for (const item of this.#items) {
            const metadata = item.media?.metadata ?? {}
            const title = metadata.title ?? _('Untitled')
            const author = metadata.authorName ?? metadata.authors?.map(a => a.name).join(', ') ?? ''
            if (!`${title} ${author}`.toLowerCase().includes(query)) continue
            const row = new Adw.ActionRow({ title, subtitle: author, activatable: true,
                use_markup: false })
            const cover = new Gtk.Image({ icon_name: 'text-x-generic-symbolic',
                pixel_size: 48, width_request: 64, height_request: 96,
                margin_top: 8, margin_bottom: 8 })
            row.add_prefix(cover)
            this.#service.cover(this.#account, item).then(file => {
                if (file && generation === this.#coverGeneration) cover.set_from_pixbuf(GdkPixbuf.Pixbuf.new_from_file_at_scale(
                    file.get_path(), 64, 96, true))
            }).catch(() => {}) // Keep the placeholder when offline or without a cover.
            const icon = new Gtk.Image({ icon_name: 'document-save-symbolic' })
            row.add_suffix(icon)
            const account = this.#account, library = this.#library
            row.connect('activated', async () => {
                row.sensitive = false
                try {
                    const file = await this.#service.download(account, library, item)
                    this.root.openFile(file)
                } catch (error) { this.#status.label = error.message }
                finally { row.sensitive = true }
            })
            this.#list.append(row)
        }
    }
    #updateDownloads() {
        if (!this.#account || !this.#library) return
        const enabled = !!this.#service.libraryState(this.#account, this.#library).downloadAll
        this.#all.active = enabled
        this.#all.tooltip_text = enabled
            ? _('Stop Automatic Downloads')
            : _('Keep this library downloaded; check for new books every five minutes')
        const status = this.#service.downloadStatus(this.#account, this.#library)
        if (!enabled) {
            this.#status.label = ''
            return
        }
        if (status?.state === 'checking') this.#status.label = _('Checking for new books…')
        else if (status?.state === 'downloading') this.#status.label =
            `${_('Downloading…')} ${status.completed + 1} / ${status.total}`
        else if (status?.state === 'error') this.#status.label =
            `${status.message}\n${_('Downloads will be retried automatically')}`
        else if (status?.state === 'ready') this.#status.label =
            _('All books downloaded. Checking for new books every five minutes.')
        else this.#status.label = _('Automatic downloads enabled. Checking every five minutes.')
    }
})
