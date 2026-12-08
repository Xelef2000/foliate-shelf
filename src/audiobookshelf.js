import Gio from 'gi://Gio'
import GLib from 'gi://GLib'
import Soup from 'gi://Soup?version=3.0'
import { normalizeServer, ebookFile, downloadName, ebookPosition,
    positionPayload, samePosition } from './audiobookshelf-core.js'

Gio._promisify(Soup.Session.prototype, 'send_and_read_async', 'send_and_read_finish')
Gio._promisify(Soup.Session.prototype, 'send_async', 'send_finish')
Gio._promisify(Gio.OutputStream.prototype, 'splice_async', 'splice_finish')

const decoder = new TextDecoder()
const root = () => pkg.datapath('audiobookshelf')
const fileAt = name => Gio.File.new_for_path(GLib.build_filenamev([root(), name]))
const read = name => {
    try { return JSON.parse(decoder.decode(fileAt(name).load_contents(null)[1])) }
    catch { return {} }
}
const write = (name, data) => {
    if (GLib.mkdir_with_parents(root(), 0o700) !== 0) throw new Error('Cannot create Audiobookshelf storage')
    fileAt(name).replace_contents(JSON.stringify(data), null, false,
        Gio.FileCreateFlags.PRIVATE | Gio.FileCreateFlags.REPLACE_DESTINATION, null)
}
const id = encodeURIComponent

class Audiobookshelf {
    #session = new Soup.Session({ timeout: 30, user_agent: pkg.userAgent })
    #state = read('state.json')
    #credentials = read('credentials.json')
    #downloads = new Map()
    #syncing = new Map()
    #listeners = new Set()
    #libraryListeners = new Set()
    #libraryJobs = new Map()
    #libraryStatus = new Map()
    #covers = new Map()
    #missingCovers = new Set()
    #coverQueue = []
    #coverWorkers = 0
    constructor() {
        this.#state.accounts ??= []
        this.#state.books ??= {}
        this.#state.libraries ??= {}
        GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
            this.checkDownloads()
            return GLib.SOURCE_REMOVE
        })
        GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 300, () => {
            this.checkDownloads()
            return GLib.SOURCE_CONTINUE
        })
        // Retry durable updates even when their books are no longer open.
        GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 30, () => {
            this.flushPending()
            return GLib.SOURCE_CONTINUE
        })
    }
    // The service owns these jobs so changing catalogs does not interrupt them.
    onLibraryChange(callback) {
        this.#libraryListeners.add(callback)
        return () => this.#libraryListeners.delete(callback)
    }
    downloadStatus(account, library) {
        return this.#libraryStatus.get(`${account.id}|${library.id}`)
    }
    #notifyLibrary(account, library, status) {
        this.#libraryStatus.set(`${account.id}|${library.id}`, status)
        for (const callback of this.#libraryListeners) callback(account, library)
    }
    setDownloadAll(account, library, enabled) {
        this.libraryState(account, library).downloadAll = enabled
        this.#save()
        this.#notifyLibrary(account, library, { state: enabled ? 'checking' : 'disabled' })
        if (enabled) return this.checkLibraryDownloads(account, library)
        return Promise.resolve()
    }
    async checkDownloads() {
        for (const library of this.libraries()) {
            if (!this.libraryState(library.account, library).downloadAll) continue
            try { await this.checkLibraryDownloads(library.account, library) }
            catch (error) { console.warn(error.message) }
        }
    }
    checkLibraryDownloads(account, library) {
        const key = `${account.id}|${library.id}`
        if (this.#libraryJobs.has(key)) return this.#libraryJobs.get(key)
        const promise = this.#checkLibraryDownloads(account, library)
        this.#libraryJobs.set(key, promise)
        return promise.finally(() => this.#libraryJobs.delete(key))
    }
    async #checkLibraryDownloads(account, library) {
        const enabled = () => this.accounts.some(a => a.id === account.id)
            && this.libraryEnabled(account, library)
            && this.libraryState(account, library).downloadAll
        if (!enabled()) return
        this.#notifyLibrary(account, library, { state: 'checking' })
        try {
            const items = await this.items(account, library)
            let completed = 0
            let failure
            for (const item of items) {
                if (!enabled()) break
                this.#notifyLibrary(account, library,
                    { state: 'downloading', completed, total: items.length })
                try { await this.download(account, library, item) }
                catch (error) { failure = error }
                completed++
            }
            if (!enabled()) return
            if (failure) throw failure
            this.#notifyLibrary(account, library, { state: 'ready', total: items.length })
        } catch (error) {
            if (enabled()) this.#notifyLibrary(account, library,
                { state: 'error', message: error.message })
            throw error
        }
    }
    cover(account, item) {
        const hash = GLib.compute_checksum_for_string(GLib.ChecksumType.SHA256,
            `${account.id}|${item.id}|${item.updatedAt ?? ''}|${item.media?.coverPath ?? ''}`, -1)
        if (this.#missingCovers.has(hash)) return Promise.resolve(null)
        const file = fileAt(`covers/${hash}`)
        if (file.query_exists(null)) return Promise.resolve(file)
        if (this.#covers.has(hash)) return this.#covers.get(hash)
        const promise = new Promise((resolve, reject) => {
            this.#coverQueue.push({ account, item, file, resolve, reject, hash })
        })
        this.#covers.set(hash, promise)
        this.#loadCovers()
        return promise
    }
    #loadCovers() {
        while (this.#coverWorkers < 4 && this.#coverQueue.length) {
            const job = this.#coverQueue.shift()
            this.#coverWorkers++
            this.#loadCover(job).then(job.resolve, job.reject).finally(() => {
                this.#covers.delete(job.hash)
                this.#coverWorkers--
                this.#loadCovers()
            })
        }
    }
    async #loadCover({ account, item, file, hash }) {
        if (!this.accounts.some(a => a.id === account.id)) return null
        const message = Soup.Message.new('GET',
            `${account.server}/api/items/${id(item.id)}/cover?width=160&height=240`)
        message.set_flags(Soup.MessageFlags.NO_REDIRECT)
        message.request_headers.append('Authorization', `Bearer ${this.#credentials[account.id]}`)
        const bytes = await this.#session.send_and_read_async(message, GLib.PRIORITY_DEFAULT, null)
        if (message.status_code === 404) {
            this.#missingCovers.add(hash)
            return null
        }
        if (message.status_code !== 200) throw new Error(`Cover failed: HTTP ${message.status_code}`)
        if (GLib.mkdir_with_parents(file.get_parent().get_path(), 0o700) !== 0)
            throw new Error('Cannot create cover cache')
        file.replace_contents(bytes.get_data(), null, false,
            Gio.FileCreateFlags.PRIVATE | Gio.FileCreateFlags.REPLACE_DESTINATION, null)
        return file
    }
    async flushPending() {
        for (const [key, book] of Object.entries(this.#state.books)) {
            if (!book.pending) continue
            try { await this.sync(key) }
            catch (error) { console.warn(error.message) }
        }
    }
    get accounts() { return this.#state.accounts }
    onChange(callback) {
        this.#listeners.add(callback)
        return () => this.#listeners.delete(callback)
    }
    #save() { write('state.json', this.#state) }
    #changed() {
        this.#save()
        for (const callback of this.#listeners) callback()
    }
    account(key) {
        const account = this.accounts.find(account => account.id === key)
        if (!account) throw new Error('Audiobookshelf account was removed')
        return account
    }
    async request(account, path, method = 'GET', body, allowMissing = false) {
        const message = Soup.Message.new(method, account.server + path)
        // Refuse redirects rather than forwarding credentials to another origin.
        message.set_flags(Soup.MessageFlags.NO_REDIRECT)
        const token = this.#credentials[account.id]
        if (token) message.request_headers.append('Authorization', `Bearer ${token}`)
        if (body) message.set_request_body_from_bytes('application/json',
            new GLib.Bytes(new TextEncoder().encode(JSON.stringify(body))))
        const cancellable = new Gio.Cancellable()
        let timeout = 0
        // Opening a cached book must not wait for a long connection timeout.
        if (method === 'GET' && path.startsWith('/api/me/progress/'))
            timeout = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 3, () => {
                timeout = 0
                cancellable.cancel()
                return GLib.SOURCE_REMOVE
            })
        let bytes
        try {
            bytes = await this.#session.send_and_read_async(message,
                GLib.PRIORITY_DEFAULT, cancellable)
        } finally {
            if (timeout) GLib.source_remove(timeout)
        }
        if (allowMissing && message.status_code === 404) return null
        if (message.status_code < 200 || message.status_code >= 300)
            throw new Error(`Audiobookshelf: HTTP ${message.status_code}${message.status_code === 401 ? ' — sign in again' : ''}`)
        const text = decoder.decode(bytes.get_data())
        // Several mutation endpoints return plain "OK".
        return text && text !== 'OK' ? JSON.parse(text) : null
    }
    async signIn(server, username, password) {
        server = normalizeServer(server)
        const result = await this.request({ server }, '/login', 'POST', { username, password })
        const token = result?.user?.token ?? result?.user?.accessToken
        if (!token || !result.user.id) throw new Error('Server did not return an access token')
        const key = `${server}|${result.user.id}`
        const account = { id: key, server, username: result.user.username }
        this.#credentials[key] = token
        write('credentials.json', this.#credentials)
        const previous = this.accounts.findIndex(a => a.id === key)
        if (previous < 0) this.accounts.push(account)
        else this.accounts[previous] = account
        this.#changed()
        await this.refresh(account)
        this.flushPending()
        return account
    }
    signOut(key) {
        this.#state.accounts = this.accounts.filter(account => account.id !== key)
        delete this.#credentials[key]
        write('credentials.json', this.#credentials)
        this.#changed()
    }
    libraries({ includeDisabled = false } = {}) {
        return this.accounts.flatMap(account =>
            (this.#state.libraries[account.id] ?? [])
                .filter(library => includeDisabled || this.libraryEnabled(account, library))
                .map(library => ({ ...library, account })))
    }
    libraryEnabled(account, library) {
        return this.libraryState(account, library).enabled !== false
    }
    setLibraryEnabled(account, library, enabled) {
        this.libraryState(account, library).enabled = enabled
        this.#changed()
    }
    async refresh(account) {
        const result = await this.request(account, '/api/libraries')
        // ABS uses mediaType "book" for both audiobook and ebook libraries.
        this.#state.libraries[account.id] = result.libraries.filter(lib => lib.mediaType === 'book')
        this.#changed()
    }
    libraryState(account, library) {
        this.#state.catalogs ??= {}
        return this.#state.catalogs[`${account.id}|${library.id}`] ??= { items: [] }
    }
    async items(account, library) {
        const items = []
        for (let page = 0;; page++) {
            const result = await this.request(account,
                `/api/libraries/${id(library.id)}/items?limit=100&page=${page}&minified=0`)
            items.push(...result.results.filter(ebookFile))
            if ((page + 1) * 100 >= result.total || !result.results.length) break
        }
        this.libraryState(account, library).items = items
        this.#save()
        return items
    }
    setDirectory(account, library, directory) {
        this.libraryState(account, library).directory = directory
        this.#save()
    }
    directory(account, library) {
        return this.libraryState(account, library).directory
            ?? GLib.build_filenamev([root(), 'books', id(account.id), id(library.id).replaceAll('.', '%2E')])
    }
    async download(account, library, item) {
        const key = `${account.id}|${item.id}`
        if (this.#downloads.has(key)) return this.#downloads.get(key)
        const promise = this.#download(account, library, item)
        this.#downloads.set(key, promise)
        try { return await promise }
        finally { this.#downloads.delete(key) }
    }
    async #download(account, library, item) {
        const key = `${account.id}|${item.id}`
        const previous = this.#state.books[key]
        // Existing downloads remain usable after choosing a new destination.
        if (previous && Gio.File.new_for_uri(previous.uri).query_exists(null))
            return Gio.File.new_for_uri(previous.uri)
        const dir = this.directory(account, library)
        if (GLib.mkdir_with_parents(dir, 0o700) !== 0) throw new Error('Cannot create download folder')
        const file = Gio.File.new_for_path(GLib.build_filenamev([dir, downloadName(item)]))
        const partial = Gio.File.new_for_path(file.get_path() + '.part')
        const message = Soup.Message.new('GET', `${account.server}/api/items/${id(item.id)}/ebook`)
        message.set_flags(Soup.MessageFlags.NO_REDIRECT)
        message.request_headers.append('Authorization', `Bearer ${this.#credentials[account.id]}`)
        let input
        try {
            input = await this.#session.send_async(message, GLib.PRIORITY_DEFAULT, null)
            if (message.status_code !== 200) throw new Error(`Download failed: HTTP ${message.status_code}`)
            const output = partial.replace(null, false, Gio.FileCreateFlags.PRIVATE, null)
            await output.splice_async(input, Gio.OutputStreamSpliceFlags.CLOSE_SOURCE
                | Gio.OutputStreamSpliceFlags.CLOSE_TARGET, GLib.PRIORITY_DEFAULT, null)
            partial.move(file, Gio.FileCopyFlags.OVERWRITE, null, null)
        } catch (error) {
            try { input?.close(null) } catch {}
            try { partial.delete(null) } catch {}
            throw error
        }
        this.#state.books[key] = { ...previous, account: account.id, item: item.id,
            uri: file.get_uri(), library: library.id }
        this.#save()
        return file
    }
    binding(file) {
        return Object.entries(this.#state.books).find(([, book]) => book.uri === file?.get_uri())?.[0]
    }
    queue(key, cfi, fraction) {
        const book = this.#state.books[key]
        if (!book || !Number.isFinite(fraction)) return
        const position = { cfi, fraction: Math.max(0, Math.min(1, fraction)), updated: Date.now() }
        if (samePosition(position, book.position)) return
        book.pending = position
        book.position = position
        this.#save() // durable even if the app closes before the network request
    }
    sync(key) {
        if (this.#syncing.has(key)) return this.#syncing.get(key)
        const promise = this.#sync(key)
        this.#syncing.set(key, promise)
        return promise.finally(() => this.#syncing.delete(key))
    }
    async #sync(key) {
        const book = this.#state.books[key]
        if (!book || !this.accounts.some(a => a.id === book.account)) return null
        const account = this.account(book.account)
        const path = `/api/me/progress/${id(book.item)}`
        const remote = ebookPosition(await this.request(account, path, 'GET', undefined, true))
        const pending = book.pending
        if (pending && (!remote || samePosition(remote, book.remote)
            || pending.updated >= remote.updated)) {
            await this.request(account, path, 'PATCH', positionPayload(pending))
            if (book.pending === pending) delete book.pending
            book.position = book.pending ?? pending
            book.remote = pending
        } else if (remote) {
            // A page turn during an in-flight request takes precedence.
            if (book.pending !== pending) return null
            delete book.pending
            book.position = remote
            book.remote = remote
        }
        this.#save()
        return book.position ?? null
    }
}

let instance
export const getAudiobookshelf = () => instance ??= new Audiobookshelf()
