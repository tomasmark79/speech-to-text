// SPDX-License-Identifier: GPL-3.0-or-later
// Runs the real window on an isolated D-Bus session; requires a playback stream.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk?version=4.0';
let failure;
GLib.timeout_add(GLib.PRIORITY_DEFAULT, 300, () => {
    const app = Gio.Application.get_default();
    const window = app?.get_active_window();
    if (!window) return GLib.SOURCE_CONTINUE;
    const children = [];
    function visit(widget) {
        children.push(widget);
        for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) visit(child);
    }
    visit(window);
    const dropdowns = children.filter(widget => widget instanceof Gtk.DropDown);
    const toggle = children.find(widget => widget instanceof Gtk.CheckButton && widget.label === 'Překládat do češtiny');
    const views = children.filter(widget => widget instanceof Gtk.TextView);
    if (!toggle || views.length !== 2) throw new Error('Missing bilingual UI');
    const translationBox = views[1].get_parent().get_parent();
    toggle.active = false;
    if (translationBox.visible) throw new Error('Translation pane was not hidden');
    toggle.active = true;
    if (!translationBox.visible) throw new Error('Translation pane was not shown');
    const inputPicker = dropdowns.find(widget => widget.model.get_string(0) === 'Mikrofon');
    const apps = dropdowns.find(widget => widget.model.get_string(0) === 'Spusťte zvuk v aplikaci…');
    inputPicker.selected = 2;
    GLib.timeout_add(GLib.PRIORITY_DEFAULT, 2500, () => {
        const picker = apps;
        const names = Array.from({length: picker.model.get_n_items()}, (_, i) => picker.model.get_string(i));
        print(JSON.stringify(names));
        if (!picker.visible || !names.some(name => /\(\d+\)$/.test(name)))
            failure = new Error('Real application picker did not show the active playback stream');
        window.close();
        app.quit();
        return GLib.SOURCE_REMOVE;
    });
    return GLib.SOURCE_REMOVE;
});
await import('../app/main.js');
if (failure) throw failure;
print('PASS: real window displays active playback and toggles the translation pane after choosing application audio');
