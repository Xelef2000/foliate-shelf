import Gtk from 'gi://Gtk?version=4.0'
import Gdk from 'gi://Gdk?version=4.0'
import { ensureIconTheme } from '../src/icon-theme.js'

Gtk.init()
const theme = Gtk.IconTheme.get_for_display(Gdk.Display.get_default())
const settings = Gtk.Settings.get_default()
const original = settings.gtk_icon_theme_name
const assert = (condition, message) => { if (!condition) throw new Error(message) }
const missing = 'FoliateShelfMissingHostTheme'
try {
    settings.gtk_icon_theme_name = missing
    assert(!theme.has_icon('sidebar-show-symbolic'), 'test theme must lack the reported icons')
    const disconnect = ensureIconTheme(theme, settings)
    assert(settings.gtk_icon_theme_name === 'Adwaita', 'unavailable host theme falls back to Adwaita')
    for (const name of ['sidebar-show-symbolic', 'application-rss+xml-symbolic',
        'user-bookmarks-symbolic', 'folder-open-symbolic', 'font-select-symbolic'])
        assert(theme.has_icon(name), `${name} must be available`)
    settings.gtk_icon_theme_name = missing
    assert(settings.gtk_icon_theme_name === 'Adwaita', 'later unavailable themes also fall back')
    settings.gtk_icon_theme_name = 'Adwaita'
    assert(settings.gtk_icon_theme_name === 'Adwaita', 'available themes are preserved')
    disconnect()
} finally { settings.gtk_icon_theme_name = original }
