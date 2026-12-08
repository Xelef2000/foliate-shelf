import Gtk from 'gi://Gtk'
import Gio from 'gi://Gio'
import GLib from 'gi://GLib'

// Desktop settings can name a host theme that is not installed in the Flatpak.
// GTK then falls back to its small built-in icon set, omitting many toolbar icons.
export const ensureIconTheme = (theme, settings) => {
    const available = name => !!name && theme.get_search_path().some(path =>
        Gio.File.new_for_path(GLib.build_filenamev([path, name, 'index.theme']))
            .query_exists(null))
    const check = () => {
        if (!available(settings.gtk_icon_theme_name) && available('Adwaita'))
            settings.gtk_icon_theme_name = 'Adwaita'
    }
    check()
    const handler = settings.connect('notify::gtk-icon-theme-name', check)
    return () => settings.disconnect(handler)
}

export const setupIconTheme = display => {
    const theme = Gtk.IconTheme.get_for_display(display)
    if (pkg.useResource) theme.add_resource_path(pkg.modulepath('/icons'))
    else theme.add_search_path(pkg.modulepath('/icons'))
    return ensureIconTheme(theme, Gtk.Settings.get_for_display(display))
}
