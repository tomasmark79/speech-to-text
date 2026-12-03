// SPDX-License-Identifier: GPL-3.0-or-later
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Pango from 'gi://Pango';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {
    SUBTITLE_APP, SUBTITLE_PATH, SUBTITLE_INTERFACE,
    subtitleBoxWidth, subtitlePositionForDrag, subtitleStyle,
} from './app/subtitle-protocol.js';

export class DesktopSubtitles {
    constructor(settings) {
        this._settings = settings;
        this._position = settings.get_value('subtitle-position').deep_unpack();
        this._label = new St.Label({reactive: true, visible: false,
            accessible_name: 'Plovoucí titulky; přesuňte tažením myší',
            style: 'font-size: 28px; font-weight: bold; color: white; ' +
                'text-shadow: 0px 2px 3px black; text-align: center; padding: 8px;'});
        this._label.clutter_text.set_line_wrap(false);
        this._label.clutter_text.set_line_alignment(Pango.Alignment.CENTER);
        // Shell chrome: no application window, decorations, focus or task switcher entry.
        Main.layoutManager.addChrome(this._label, {affectsStruts: false, trackFullscreen: false});
        this._label.connect('event', (_actor, event) => this._event(event));
        this._label.connect('notify::mapped', () => {
            if (!this._label.mapped) this._endDrag();
        });
        this._monitors = Main.layoutManager.connect('monitors-changed', () => {
            this._endDrag();
            this._place();
        });
        this._session = Main.sessionMode.connect('updated', () => this._visibility());
        this._appearanceSignals = [
            'subtitle-width', 'subtitle-font-size',
            'subtitle-text-color', 'subtitle-background-color',
            'subtitle-background-opacity', 'subtitle-padding', 'subtitle-border-radius',
        ].map(key => settings.connect(`changed::${key}`, () => this._place()));
        this._subscription = Gio.DBus.session.signal_subscribe(SUBTITLE_APP,
            SUBTITLE_INTERFACE, 'Changed', SUBTITLE_PATH, null, Gio.DBusSignalFlags.NONE,
            (_connection, _sender, _path, _iface, _signal, parameters) => {
                if (!parameters.is_of_type(new GLib.VariantType('(bs)'))) return;
                const [enabled, text] = parameters.deep_unpack();
                this._text = enabled ? text.split('\n').slice(0, 2)
                    .map(line => Array.from(line).slice(0, 38).join('')).join('\n') : '';
                this._label.text = this._text;
                this._place();
                this._visibility();
            });
        this._watch = Gio.bus_watch_name(Gio.BusType.SESSION, SUBTITLE_APP,
            Gio.BusNameWatcherFlags.NONE, null, () => {
                this._text = '';
                this._visibility();
            });
    }

    _visibility() {
        this._label.visible = Boolean(this._text) && !Main.sessionMode.isLocked &&
            !Main.sessionMode.isGreeter;
        if (!this._label.visible) this._endDrag();
    }

    _place() {
        const monitors = Main.layoutManager.monitors;
        const monitor = monitors[this._position[0]] ?? Main.layoutManager.primaryMonitor;
        if (!monitor) return;
        const maxWidth = this._settings.get_int('subtitle-width');
        const limitWidth = Math.min(maxWidth, monitor.width * 0.95);
        const preferredFontSize = this._settings.get_int('subtitle-font-size');
        const appearance = {
            textColor: this._settings.get_string('subtitle-text-color'),
            backgroundColor: this._settings.get_string('subtitle-background-color'),
            backgroundOpacity: this._settings.get_int('subtitle-background-opacity'),
            padding: this._settings.get_int('subtitle-padding'),
            borderRadius: this._settings.get_int('subtitle-border-radius'),
        };
        const style = (size, extraVertical = 0) => subtitleStyle({
            ...appearance, fontSize: size, extraVertical,
        });

        // Measure in logical stage pixels via Clutter's preferred size so
        // fractional monitor scaling never inflates the label box width.
        this._label.set_width(-1);
        this._label.set_height(-1);
        this._label.set_style(style(preferredFontSize));
        this._label.ensure_style();
        const [, naturalWidth] = this._label.get_preferred_width(-1);

        // Keep a fixed two-line box height, even for a one-line cue.
        const savedText = this._label.text;
        this._label.text = 'Ag\nAg';
        const [, twoLineHeight] = this._label.get_preferred_height(-1);
        this._label.text = savedText;

        const fontSize = naturalWidth > limitWidth
            ? Math.max(8, preferredFontSize * limitWidth / naturalWidth)
            : preferredFontSize;
        this._label.set_style(style(fontSize));
        this._label.ensure_style();
        const [, renderedWidth] = this._label.get_preferred_width(-1);
        const [, renderedHeight] = this._label.get_preferred_height(-1);

        const boxWidth = subtitleBoxWidth(renderedWidth, maxWidth, monitor.width);
        const height = Math.max(Math.ceil(twoLineHeight), Math.ceil(renderedHeight));
        this._label.set_size(boxWidth, height);

        // Center the actual lines inside the fixed box, including scaled text.
        const extraVertical = Math.max(0, Math.floor((height - renderedHeight) / 2));
        this._label.set_style(style(fontSize, extraVertical));
        this._label.set_position(
            monitor.x + Math.max(0, monitor.width - boxWidth) * this._position[1],
            monitor.y + Math.max(0, monitor.height - height) * this._position[2]);
    }

    _event(event) {
        const type = event.type();
        if (type === Clutter.EventType.BUTTON_PRESS && event.get_button() === 1) {
            const [x, y] = event.get_coords();
            this._endDrag();
            this._drag = [x - this._label.x, y - this._label.y];
            this._grab = global.stage.grab(this._label);
            return Clutter.EVENT_STOP;
        }
        if (!this._drag) return Clutter.EVENT_PROPAGATE;
        if (type === Clutter.EventType.MOTION) {
            const [x, y] = event.get_coords();
            const next = subtitlePositionForDrag({
                x, y,
                dragX: this._drag[0],
                dragY: this._drag[1],
                boxWidth: this._label.width,
                boxHeight: this._label.height,
                maxWidth: this._settings.get_int('subtitle-width'),
                monitors: Main.layoutManager.monitors,
            });
            if (next) {
                this._position = next;
                this._place();
            }
            return Clutter.EVENT_STOP;
        }
        if (type === Clutter.EventType.BUTTON_RELEASE && event.get_button() === 1) {
            this._endDrag();
            return Clutter.EVENT_STOP;
        }
        if (type === Clutter.EventType.KEY_PRESS && event.get_key_symbol() === Clutter.KEY_Escape) {
            this._endDrag();
            return Clutter.EVENT_STOP;
        }
        return Clutter.EVENT_PROPAGATE;
    }

    _endDrag() {
        this._grab?.dismiss();
        this._grab = null;
        if (this._drag)
            this._settings.set_value('subtitle-position', new GLib.Variant('(idd)', this._position));
        this._drag = null;
    }

    destroy() {
        this._endDrag();
        Gio.DBus.session.signal_unsubscribe(this._subscription);
        Gio.bus_unwatch_name(this._watch);
        Main.layoutManager.disconnect(this._monitors);
        Main.sessionMode.disconnect(this._session);
        for (const signal of this._appearanceSignals) this._settings.disconnect(signal);
        Main.layoutManager.removeChrome(this._label);
        this._label.destroy();
    }
}
