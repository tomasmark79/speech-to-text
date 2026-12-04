// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Tomáš Mark
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import St from 'gi://St';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import {SUBTITLE_APP, SUBTITLE_PATH, SUBTITLE_INTERFACE} from './app/subtitle-protocol.js';
import {DesktopSubtitles} from './subtitles.js';

export default class SpeechToTextExtension extends Extension {
    enable() {
        this._subtitles = new DesktopSubtitles(this.getSettings());
        this._button = new PanelMenu.Button(0.0, this.metadata.name);
        const box = new St.BoxLayout({style_class: 'panel-status-menu-box'});
        this._icon = new St.Icon({
            icon_name: 'media-view-subtitles-symbolic',
            style_class: 'system-status-icon',
        });
        this._indicator = new St.Widget({
            visible: false,
            y_align: Clutter.ActorAlign.CENTER,
            style: 'width: 7px; height: 7px; border-radius: 99px; ' +
                'background-color: #33d17a; margin-left: 3px;',
        });
        box.add_child(this._icon);
        box.add_child(this._indicator);
        this._button.add_child(box);
        const open = new PopupMenu.PopupMenuItem('Otevřít přepis audia');
        open.connect('activate', () => this._openWindow());
        this._button.menu.addMenuItem(open);
        this._stopItem = new PopupMenu.PopupMenuItem('Ukončit přepis na pozadí');
        this._stopItem.visible = false;
        this._stopItem.connect('activate', () => {
            this._process?.send_signal(15);
            this._process = null;
            this._stopItem.visible = false;
            this._setTranscribing(false);
        });
        this._button.menu.addMenuItem(this._stopItem);
        Main.panel.addToStatusArea(this.uuid, this._button);
        this._stateSub = Gio.DBus.session.signal_subscribe(SUBTITLE_APP,
            SUBTITLE_INTERFACE, 'StateChanged', SUBTITLE_PATH, null, Gio.DBusSignalFlags.NONE,
            (_connection, _sender, _path, _iface, _signal, parameters) => {
                if (!parameters.is_of_type(new GLib.VariantType('(b)'))) return;
                const [active] = parameters.deep_unpack();
                this._setTranscribing(active);
            });
        this._stateWatch = Gio.bus_watch_name(Gio.BusType.SESSION, SUBTITLE_APP,
            Gio.BusNameWatcherFlags.NONE, null, () => this._setTranscribing(false));
    }

    _setTranscribing(active) {
        if (!this._icon || !this._indicator || !this._button) return;
        this._indicator.visible = active;
        this._icon.style = active ? 'color: #33d17a;' : '';
        this._button.accessible_name = active
            ? `${this.metadata.name} (přepis běží)` : this.metadata.name;
    }

    _openWindow() {
        try {
            // Gtk.Application presents the existing window on repeated activation.
            const process = Gio.Subprocess.new(
                ['gjs', '-m', `${this.path}/app/main.js`], Gio.SubprocessFlags.NONE);
            if (!this._process) {
                this._process = process;
                this._stopItem.visible = true;
            }
            process.wait_async(null, (source, result) => {
                try {
                    source.wait_finish(result);
                } catch (error) {
                    console.error(error);
                }
                if (this._process === source) {
                    this._process = null;
                    if (this._stopItem) this._stopItem.visible = false;
                    this._setTranscribing(false);
                }
            });
        } catch (error) {
            Main.notifyError(this.metadata.name, error.message);
        }
    }

    disable() {
        if (this._stateSub) {
            Gio.DBus.session.signal_unsubscribe(this._stateSub);
            this._stateSub = 0;
        }
        if (this._stateWatch) {
            Gio.bus_unwatch_name(this._stateWatch);
            this._stateWatch = 0;
        }
        this._subtitles?.destroy();
        this._subtitles = null;
        // SIGTERM lets the companion close its socket and audio subprocess.
        this._process?.send_signal(15);
        this._process = null;
        this._stopItem = null;
        this._icon = null;
        this._indicator = null;
        this._button?.destroy();
        this._button = null;
    }
}
