// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Tomáš Mark
import Gdk from 'gi://Gdk?version=4.0';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk?version=4.0';
import {TranscriptionClient} from './client.js';
import {Transcript} from './transcript.js';
import {listApplications} from './pipewire.js';
import {
    DEFAULT_TRANSLATION_API_URL,
    LiveTranslation,
    normalizeTranslationApiUrl,
} from './translation.js';
import {loadModels, modelLanguages} from './models.js';
import {VisibleTranscript} from './visible-transcript.js';
import {SUBTITLE_PATH, SUBTITLE_INTERFACE, SubtitlePlayer} from './subtitle-protocol.js';

const directory = Gio.File.new_for_uri(import.meta.url).get_parent().get_parent().get_path();
const schemaSource = Gio.SettingsSchemaSource.new_from_directory(
    `${directory}/schemas`, Gio.SettingsSchemaSource.get_default(), false);
const settings = new Gio.Settings({
    settings_schema: schemaSource.lookup('org.gnome.shell.extensions.speech-to-text', false),
});
const application = new Gtk.Application({application_id: 'name.digitalspace.SpeechToText'});
let client;
let window;
let translator;
let held = false;
let cleanupApp = null;

application.connect('activate', () => {
    if (window) {
        if (held) {
            application.release();
            held = false;
        }
        window.present();
        return;
    }
    window = new Gtk.ApplicationWindow({
        application, title: 'Speech to Text', default_width: 760, default_height: 760,
    });
    const box = new Gtk.Box({orientation: Gtk.Orientation.VERTICAL, spacing: 12,
        margin_top: 16, margin_bottom: 16, margin_start: 16, margin_end: 16});
    window.set_child(box);
    const server = new Gtk.Entry({text: settings.get_string('server-url'), hexpand: true});
    const serverRow = new Gtk.Box({spacing: 12});
    serverRow.append(new Gtk.Label({label: 'Server'}));
    serverRow.append(server);
    box.append(serverRow);
    const modelRow = new Gtk.Box({spacing: 12});
    const modelPicker = Gtk.DropDown.new_from_strings(['Výchozí model serveru']);
    modelPicker.hexpand = true;
    const refreshModels = new Gtk.Button({label: 'Obnovit modely'});
    modelRow.append(new Gtk.Label({label: 'Model'}));
    modelRow.append(modelPicker);
    const languageLabel = new Gtk.Label({label: 'Jazyk', visible: false});
    const languagePicker = Gtk.DropDown.new_from_strings([]);
    languagePicker.visible = false;
    languagePicker.tooltip_text = 'Jazyk přepisu; auto = autodetekce';
    modelRow.append(languageLabel);
    modelRow.append(languagePicker);
    modelRow.append(refreshModels);
    box.append(modelRow);
    const modelStatus = new Gtk.Label({xalign: 0, wrap: true});
    box.append(modelStatus);
    let models = [];
    let modelLoading = false;
    let modelCancel = null;
    let modelRevision = 0;
    let languages = [];
    const updateLanguages = () => {
        const model = models[modelPicker.selected];
        languages = modelLanguages(model);
        languagePicker.model = Gtk.StringList.new(languages);
        languagePicker.selected = Math.max(0, languages.indexOf(model?.language));
        languagePicker.visible = languageLabel.visible = languages.filter(code => code !== 'auto').length > 1;
    };
    modelPicker.connect('notify::selected', updateLanguages);
    const updateModels = async () => {
        if (client?.active) return;
        modelCancel?.cancel();
        modelCancel = new Gio.Cancellable();
        const revision = ++modelRevision;
        modelLoading = true;
        start.sensitive = false;
        modelPicker.sensitive = false;
        languagePicker.sensitive = false;
        try {
            const data = await loadModels(server.text.trim(), modelCancel);
            if (revision !== modelRevision || disposed) return;
            models = data.models;
            const preferred = settings.get_string('model-id');
            modelPicker.model = Gtk.StringList.new(models.length ? models.map(m => m.name) : ['Výchozí model serveru']);
            let index = models.findIndex(m => m.id === preferred);
            if (index < 0) index = models.findIndex(m => m.id === data.default);
            modelPicker.selected = Math.max(0, index);
            modelStatus.label = 'Model se načte při spuštění přepisu.';
        } catch (error) {
            if (revision !== modelRevision || disposed) return;
            models = [];
            modelPicker.model = Gtk.StringList.new(['Výchozí model serveru']);
            modelPicker.selected = 0;
            modelStatus.label = `Seznam modelů není dostupný (${error.message}); použije se výchozí model serveru.`;
        } finally {
            if (revision === modelRevision && !disposed) {
                modelLoading = false;
                modelPicker.sensitive = true;
                languagePicker.sensitive = true;
                updateLanguages();
                start.sensitive = !client?.active;
            }
        }
    };
    refreshModels.connect('clicked', updateModels);
    server.connect('changed', () => {
        modelRevision++;
        modelCancel?.cancel();
        models = [];
        modelLoading = false;
        modelPicker.model = Gtk.StringList.new(['Výchozí model serveru']);
        modelPicker.selected = 0;
        modelPicker.sensitive = true;
        start.sensitive = !client?.active;
        updateLanguages();
        languagePicker.sensitive = true;
        modelStatus.label = 'Pro tuto adresu obnovte seznam modelů.';
    });

    const inputRow = new Gtk.Box({spacing: 12});
    const input = Gtk.DropDown.new_from_strings(['Mikrofon', 'Audio soubor', 'Zvuk aplikace']);
    const source = new Gtk.Entry({text: settings.get_string('audio-source'),
        placeholder_text: 'default', hexpand: true,
        tooltip_text: 'Název vstupu PulseAudio / PipeWire Pulse; default = výchozí mikrofon'});
    const choose = new Gtk.Button({label: 'Vybrat soubor…', visible: false, hexpand: true});
    const applications = Gtk.DropDown.new_from_strings(['Spusťte zvuk v aplikaci…']);
    applications.hexpand = true;
    applications.visible = false;
    const applicationHint = new Gtk.Label({xalign: 0, wrap: true, visible: false,
        label: 'Spusťte video nebo zvuk. Potom vyberte aplikaci a stiskněte Spustit.'});
    let streams = [];
    let refreshing = false;
    let disposed = false;
    let initialized = false;
    const discoveryCancel = new Gio.Cancellable();
    const refreshApplications = async () => {
        if (refreshing || disposed || client?.active || input.selected !== 2)
            return;
        refreshing = true;
        try {
            const next = await listApplications(discoveryCancel);
            if (disposed) return;
            const selected = streams[applications.selected]?.serial;
            if (JSON.stringify(next) !== JSON.stringify(streams)) {
                streams = next;
                applications.model = Gtk.StringList.new(streams.length ?
                    streams.map(stream => stream.label) : ['Žádná aplikace se zvukem']);
                const index = streams.findIndex(stream => stream.serial === selected);
                applications.selected = index >= 0 ? index :
                    (!initialized && streams.length ? 0 : Gtk.INVALID_LIST_POSITION);
                if (streams.length) initialized = true;
            }
            applicationHint.label = streams.length ?
                'Zachytává se pouze vybraný zvukový stream. Přehrávání ve sluchátkách pokračuje.' :
                'Spusťte video nebo zvuk v aplikaci; seznam se obnovuje automaticky.';
        } catch (error) {
            if (!disposed) applicationHint.label = `Nelze načíst aplikace: ${error.message}`;
        } finally { refreshing = false; }
    };
    const discoveryTimer = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 2, () => {
        refreshApplications();
        return GLib.SOURCE_CONTINUE;
    });
    let file = null;
    let chooser = null;
    input.connect('notify::selected', () => {
        source.visible = input.selected === 0;
        choose.visible = input.selected === 1;
        applications.visible = input.selected === 2;
        applicationHint.visible = input.selected === 2;
        refreshApplications();
    });
    choose.connect('clicked', () => {
        chooser = new Gtk.FileChooserNative({title: 'Vyberte audio soubor',
            transient_for: window, action: Gtk.FileChooserAction.OPEN,
            accept_label: 'Vybrat', cancel_label: 'Zrušit'});
        chooser.connect('response', (dialog, response) => {
            if (response === Gtk.ResponseType.ACCEPT) {
                file = dialog.get_file()?.get_path() ?? null;
                choose.label = file ? GLib.path_get_basename(file) : 'Vybrat místní soubor…';
                choose.tooltip_text = file;
            }
            dialog.destroy();
            chooser = null;
        });
        chooser.show();
    });
    inputRow.append(input);
    inputRow.append(source);
    inputRow.append(choose);
    inputRow.append(applications);
    box.append(inputRow);
    box.append(applicationHint);

    const controls = new Gtk.Box({spacing: 12});
    const start = new Gtk.Button({label: 'Spustit'});
    start.add_css_class('suggested-action');
    const stop = new Gtk.Button({label: 'Zastavit', sensitive: false});
    controls.append(start);
    controls.append(stop);
    const clear = new Gtk.Button({label: 'Vymazat texty',
        tooltip_text: 'Vymaže přepis i překlad; probíhající poslech pokračuje.'});
    controls.append(clear);
    const translateToggle = new Gtk.CheckButton({label: 'Překládat do češtiny',
        active: settings.get_boolean('translation-enabled')});
    controls.append(translateToggle);
    box.append(controls);
    const translationApiRow = new Gtk.Box({spacing: 12});
    const translationApiUrl = new Gtk.Entry({
        text: settings.get_string('translation-api-url') || DEFAULT_TRANSLATION_API_URL,
        placeholder_text: DEFAULT_TRANSLATION_API_URL,
        hexpand: true,
        tooltip_text: 'Základní adresa serveru Translation API (např. http://127.0.0.1:5001)',
    });
    translationApiRow.append(new Gtk.Label({label: 'Translation API'}));
    translationApiRow.append(translationApiUrl);
    box.append(translationApiRow);
    const subtitleRow = new Gtk.Box({spacing: 12});
    const subtitleToggle = new Gtk.CheckButton({label: 'Plovoucí titulky na ploše',
        active: settings.get_boolean('subtitles-enabled')});
    const subtitleSource = Gtk.DropDown.new_from_strings(['Přepis', 'Český překlad']);
    subtitleSource.selected = settings.get_string('subtitle-source') === 'translation' ? 1 : 0;
    subtitleRow.append(subtitleToggle);
    subtitleRow.append(subtitleSource);
    box.append(subtitleRow);
    const subtitleAppearance = new Gtk.Box({orientation: Gtk.Orientation.VERTICAL, spacing: 4});
    const addSubtitleSlider = (label, key, minimum, maximum, step, tooltip,
        format = value => `${value} px`) => {
        const row = new Gtk.Box({spacing: 12});
        const scale = Gtk.Scale.new_with_range(Gtk.Orientation.HORIZONTAL, minimum, maximum, step);
        scale.hexpand = true;
        scale.draw_value = false;
        scale.set_value(settings.get_int(key));
        scale.tooltip_text = tooltip;
        const value = new Gtk.Label({label: format(settings.get_int(key)), width_chars: 7, xalign: 1});
        const title = new Gtk.Label({label, xalign: 0, width_chars: 16, mnemonic_widget: scale});
        row.append(title);
        row.append(scale);
        row.append(value);
        scale.connect('value-changed', () => {
            const selected = Math.round(scale.get_value());
            value.label = format(selected);
            settings.set_int(key, selected);
        });
        subtitleAppearance.append(row);
        return scale;
    };
    addSubtitleSlider('Šířka titulků', 'subtitle-width', 300, 1800, 25,
        'Šířka oblasti titulků; přizpůsobí se velikosti monitoru.');
    addSubtitleSlider('Velikost písma', 'subtitle-font-size', 16, 64, 1,
        'Dlouhé řádky se podle potřeby zmenší, aby se vešly do zvolené šířky.');
    const subtitleSpeed = addSubtitleSlider('Rychlost střídání', 'subtitle-speed', 50, 200, 5,
        '1× = původní tempo. Vyšší hodnota zkrátí dobu čtení ve stejném poměru a pomůže dohnat skluz.',
        value => `${(value / 100).toFixed(2).replace('.', ',')}×`);
    subtitleSpeed.add_mark(100, Gtk.PositionType.BOTTOM, '1×');
    const rgbaToHex = rgba => {
        const channel = v => Math.max(0, Math.min(255, Math.round(v * 255)))
            .toString(16).padStart(2, '0');
        return `#${channel(rgba.red)}${channel(rgba.green)}${channel(rgba.blue)}`;
    };
    const makeColorButton = (key, title, tooltip) => {
        const rgba = new Gdk.RGBA();
        if (!rgba.parse(settings.get_string(key))) rgba.parse('#000000');
        const button = new Gtk.ColorDialogButton({
            dialog: new Gtk.ColorDialog({title, with_alpha: false}),
            rgba,
            tooltip_text: tooltip,
        });
        button.connect('notify::rgba', () => settings.set_string(key, rgbaToHex(button.rgba)));
        return button;
    };
    const bgRow = new Gtk.Box({spacing: 12});
    const bgScale = Gtk.Scale.new_with_range(Gtk.Orientation.HORIZONTAL, 0, 100, 5);
    bgScale.hexpand = true;
    bgScale.draw_value = false;
    bgScale.set_value(settings.get_int('subtitle-background-opacity'));
    bgScale.tooltip_text = '0 % = bez pozadí; vyšší hodnota zvýší kontrast titulků na světlém pozadí.';
    const bgValue = new Gtk.Label({
        label: `${settings.get_int('subtitle-background-opacity')} %`,
        width_chars: 5, xalign: 1,
    });
    bgScale.connect('value-changed', () => {
        const selected = Math.round(bgScale.get_value());
        bgValue.label = `${selected} %`;
        settings.set_int('subtitle-background-opacity', selected);
    });
    bgRow.append(new Gtk.Label({label: 'Krytí pozadí', xalign: 0, width_chars: 16, mnemonic_widget: bgScale}));
    bgRow.append(bgScale);
    bgRow.append(bgValue);
    bgRow.append(new Gtk.Label({label: 'Pozadí'}));
    bgRow.append(makeColorButton('subtitle-background-color', 'Barva pozadí titulků', 'Barva pozadí pod titulky'));
    bgRow.append(new Gtk.Label({label: 'Text'}));
    bgRow.append(makeColorButton('subtitle-text-color', 'Barva písma titulků', 'Barva textu titulků'));
    subtitleAppearance.append(bgRow);
    addSubtitleSlider('Okraj rámečku', 'subtitle-padding', 4, 40, 2,
        'Velikost vnitřního okraje rámečku kolem textu titulků.');
    addSubtitleSlider('Zakulacení rohů', 'subtitle-border-radius', 0, 32, 2,
        'Zakulacení rohů rámečku pozadí pod titulky.');
    box.append(subtitleAppearance);
    const subtitleHint = new Gtk.Label({xalign: 0, wrap: true});
    box.append(subtitleHint);
    const status = new Gtk.Label({label: 'Připraveno.', xalign: 0, wrap: true, selectable: true});
    box.append(status);
    const transcript = new Gtk.TextView({editable: false, cursor_visible: false,
        wrap_mode: Gtk.WrapMode.WORD_CHAR, left_margin: 12, right_margin: 12,
        top_margin: 12, bottom_margin: 12, vexpand: true});
    const scroll = new Gtk.ScrolledWindow({vexpand: true, has_frame: true, child: transcript});
    box.append(new Gtk.Label({label: 'Přepis', xalign: 0}));
    box.append(scroll);
    const translationBox = new Gtk.Box({orientation: Gtk.Orientation.VERTICAL, spacing: 8, vexpand: true});
    translationBox.append(new Gtk.Label({label: 'Český překlad', xalign: 0}));
    const translatedView = new Gtk.TextView({editable: false, cursor_visible: false,
        wrap_mode: Gtk.WrapMode.WORD_CHAR, left_margin: 12, right_margin: 12,
        top_margin: 12, bottom_margin: 12, vexpand: true});
    const translatedScroll = new Gtk.ScrolledWindow({vexpand: true, has_frame: true, child: translatedView});
    translationBox.append(translatedScroll);
    const translationStatus = new Gtk.Label({xalign: 0, wrap: true});
    translationBox.append(translationStatus);
    box.append(translationBox);
    const translatedCaptions = new Transcript(translatedView, translatedScroll);
    const captions = new Transcript(transcript, scroll);
    let lastSubtitle = null;
    const subtitlePlayer = new SubtitlePlayer();
    let subtitleMode = null;
    const publishSubtitle = () => {
        const enabled = subtitleToggle.active;
        const translated = subtitleSource.selected === 1;
        subtitleSource.sensitive = enabled;
        subtitleAppearance.visible = enabled;
        subtitleHint.visible = enabled;
        subtitleHint.label = translated && !translateToggle.active ?
            'Pro české titulky zapněte také Překládat do češtiny.' :
            'Titulky přesuňte tažením myší. Při běžícím přepisu můžete okno zavřít – poběží dál v horní liště.';
        const source = enabled ? (translated ?
            (translateToggle.active ? translatedCaptions.text : '') : captions.text) : '';
        const now = GLib.get_monotonic_time() / 1000;
        const mode = `${enabled}:${translated}:${translated && translateToggle.active}`;
        if (mode !== subtitleMode) {
            subtitlePlayer.seekLatest(source, now);
            subtitleMode = mode;
        } else {
            subtitlePlayer.update(source, now);
        }
        const text = subtitlePlayer.tick(now, settings.get_int('subtitle-speed') / 100);
        const snapshot = JSON.stringify([enabled, text]);
        if (snapshot === lastSubtitle) return;
        application.get_dbus_connection().emit_signal(null, SUBTITLE_PATH,
            SUBTITLE_INTERFACE, 'Changed', new GLib.Variant('(bs)', [enabled, text]));
        lastSubtitle = snapshot;
    };
    const subtitleTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 100, () => {
        publishSubtitle();
        return GLib.SOURCE_CONTINUE;
    });
    subtitleToggle.connect('toggled', () => {
        settings.set_boolean('subtitles-enabled', subtitleToggle.active);
        publishSubtitle();
    });
    subtitleSource.connect('notify::selected', () => {
        settings.set_string('subtitle-source', subtitleSource.selected === 1 ? 'translation' : 'transcript');
        publishSubtitle();
    });
    const enableTranslation = () => {
        translator?.close();
        translator = null;
        translationBox.visible = translateToggle.active;
        translationApiRow.visible = translateToggle.active;
        settings.set_boolean('translation-enabled', translateToggle.active);
        if (translateToggle.active) {
            translatedCaptions.reset();
            let apiUrl;
            try {
                apiUrl = normalizeTranslationApiUrl(translationApiUrl.text);
                settings.set_string('translation-api-url', apiUrl);
            } catch (error) {
                translationStatus.label = error.message;
                publishSubtitle();
                return;
            }
            translator = new LiveTranslation({
                url: apiUrl,
                onText: text => {
                    translatedCaptions.update(text);
                    publishSubtitle();
                },
                onStatus: text => { translationStatus.label = text; },
            });
            translator.update(captions.text);
            if (!client?.active) translator.finish();
        }
        publishSubtitle();
    };
    const visibleTranscript = new VisibleTranscript();
    translateToggle.connect('toggled', enableTranslation);
    translationApiUrl.connect('activate', enableTranslation);
    translationApiUrl.connect('changed', () => {
        if (!translateToggle.active) return;
        try {
            const apiUrl = normalizeTranslationApiUrl(translationApiUrl.text);
            if (apiUrl !== settings.get_string('translation-api-url'))
                enableTranslation();
        } catch (error) {
            translationStatus.label = error.message;
        }
    });
    enableTranslation();
    let lastTranscriptionActive = null;
    const emitTranscriptionState = active => {
        const flag = Boolean(active);
        if (flag === lastTranscriptionActive) return;
        lastTranscriptionActive = flag;
        application.get_dbus_connection()?.emit_signal(null, SUBTITLE_PATH,
            SUBTITLE_INTERFACE, 'StateChanged', new GLib.Variant('(b)', [flag]));
    };
    client = new TranscriptionClient({
        onText: text => {
            const visible = visibleTranscript.update(text);
            captions.update(visible);
            publishSubtitle();
            translator?.update(visible);
        },
        onState: (text, active) => {
            status.label = text;
            emitTranscriptionState(active);
            if (!active) translator?.finish();
            start.sensitive = !active;
            stop.sensitive = active && !client.stopping;
            for (const widget of [server, input, source, choose, applications, modelPicker, languagePicker, refreshModels])
                widget.sensitive = !active;
        },
    });
    start.connect('clicked', async () => {
        if (modelLoading) return;
        if (input.selected === 1 && !file) {
            status.label = 'Nejdříve vyberte audio soubor.';
            return;
        }
        const selectedApplication = input.selected === 2 ? streams[applications.selected] : null;
        if (input.selected === 2) {
            if (!selectedApplication) {
                status.label = 'Nejdříve vyberte aplikaci, která přehrává zvuk.';
                return;
            }
            start.sensitive = false;
            try {
                const current = await listApplications(discoveryCancel);
                if (disposed) return;
                if (!current.some(stream => stream.serial === selectedApplication.serial))
                    throw new Error('Zvukový stream již skončil. Vyberte aktuální aplikaci.');
            } catch (error) {
                if (!disposed) status.label = error.message;
                return;
            } finally { if (!disposed) start.sensitive = true; }
        }
        const url = server.text.trim();
        const audioSource = source.text.trim() || 'default';
        settings.set_string('server-url', url);
        settings.set_string('audio-source', audioSource);
        visibleTranscript.reset();
        captions.reset();
        translatedCaptions.reset();
        translator?.reset();
        publishSubtitle();
        const modelId = models[modelPicker.selected]?.id;
        const language = languages[languagePicker.selected];
        if (modelId) settings.set_string('model-id', modelId);
        client.start(url, selectedApplication ? {modelId, language, applicationSerial: selectedApplication.serial,
            applicationLabel: selectedApplication.label} :
            {modelId, language, file: input.selected === 1 ? file : null, source: audioSource});
    });
    stop.connect('clicked', () => client.stop());
    clear.connect('clicked', () => {
        visibleTranscript.clear();
        captions.reset();
        translatedCaptions.reset();
        translator?.reset();
        publishSubtitle();
    });
    const cleanup = () => {
        if (disposed) return;
        disposed = true;
        GLib.source_remove(subtitleTimer);
        modelCancel?.cancel();
        GLib.source_remove(discoveryTimer);
        discoveryCancel.cancel();
        chooser?.destroy();
        client.close();
        translator?.close();
        emitTranscriptionState(false);
        application.get_dbus_connection()?.emit_signal(null, SUBTITLE_PATH,
            SUBTITLE_INTERFACE, 'Changed', new GLib.Variant('(bs)', [false, '']));
        if (held) {
            application.release();
            held = false;
        }
        window = null;
        cleanupApp = null;
    };
    cleanupApp = cleanup;
    window.connect('close-request', () => {
        if (client?.active) {
            if (!held) {
                application.hold();
                held = true;
            }
            window.hide();
            return true;
        }
        cleanup();
        return false;
    });
    window.present();
    updateModels();
});
application.connect('shutdown', () => { cleanupApp?.(); client?.close(); translator?.close(); });
// GLibUnix was split out in GLib 2.80; retain the GNOME 45 fallback.
let addSignal;
try {
    addSignal = (await import('gi://GLibUnix?version=2.0')).default.signal_add;
} catch (_) {
    addSignal = GLib.unix_signal_add;
}
const signal = addSignal(GLib.PRIORITY_DEFAULT, 15, () => {
    cleanupApp?.();
    client?.close();
    application.quit();
    return GLib.SOURCE_CONTINUE;
});
// Yield the JS stack so Promise continuations (PipeWire discovery and start) run.
await application.runAsync(ARGV);
GLib.source_remove(signal);
