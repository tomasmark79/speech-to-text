// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Tomáš Mark
import Gio from 'gi://Gio';
import St from 'gi://St';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import {DesktopSubtitles} from './subtitles.js';

export default class SpeechToTextExtension extends Extension {
    enable() {
        this._subtitles = new DesktopSubtitles(this.getSettings());
        this._button = new PanelMenu.Button(0.0, this.metadata.name);
        this._button.add_child(new St.Icon({
            icon_name: 'audio-input-microphone-symbolic',
            style_class: 'system-status-icon',
        }));
        const open = new PopupMenu.PopupMenuItem('Otevřít přepis audia');
        open.connect('activate', () => this._openWindow());
        this._button.menu.addMenuItem(open);
        this._stopItem = new PopupMenu.PopupMenuItem('Ukončit přepis na pozadí');
        this._stopItem.visible = false;
        this._stopItem.connect('activate', () => {
            this._process?.send_signal(15);
            this._process = null;
            this._stopItem.visible = false;
        });
        this._button.menu.addMenuItem(this._stopItem);
        Main.panel.addToStatusArea(this.uuid, this._button);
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
                }
            });
        } catch (error) {
            Main.notifyError(this.metadata.name, error.message);
        }
    }

    disable() {
        this._subtitles?.destroy();
        this._subtitles = null;
        // SIGTERM lets the companion close its socket and audio subprocess.
        this._process?.send_signal(15);
        this._process = null;
        this._stopItem = null;
        this._button?.destroy();
        this._button = null;
    }
}
