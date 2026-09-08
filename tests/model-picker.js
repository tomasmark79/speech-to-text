import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk?version=4.0';
import Soup from 'gi://Soup?version=3.0';
GLib.setenv('GSETTINGS_BACKEND', 'memory', true);
const directory = Gio.File.new_for_uri(import.meta.url).get_parent().get_parent().get_path();
const schemaSource = Gio.SettingsSchemaSource.new_from_directory(
    `${directory}/schemas`, Gio.SettingsSchemaSource.get_default(), false);
const settings = new Gio.Settings({settings_schema:
    schemaSource.lookup('org.gnome.shell.extensions.speech-to-text', false)});
const server = new Soup.Server();
server.add_handler('/models', (_server, message) => {
    message.set_status(200, null);
    message.set_response('application/json', Soup.MemoryUse.COPY, JSON.stringify({
        default:'parakeet', models:[
            {id:'parakeet', name:'Parakeet', language:'en', languages:['en']},
            {id:'nemotron', name:'Nemotron', language:'auto', languages:['auto', 'cs-CZ', 'en-US']},
        ],
    }));
});
server.listen_local(0, Soup.ServerListenOptions.IPV4_ONLY);
settings.set_string('server-url', `ws://127.0.0.1:${server.get_uris()[0].get_port()}/asr`);
settings.set_boolean('translation-enabled', false);
let failure;
let attempts = 0;
GLib.timeout_add(GLib.PRIORITY_DEFAULT, 500, () => {
    const app = Gio.Application.get_default();
    const window = app?.get_active_window();
    if (!window) return GLib.SOURCE_CONTINUE;
    const widgets = [];
    function visit(w) { widgets.push(w); for (let c = w.get_first_child(); c; c = c.get_next_sibling()) visit(c); }
    visit(window);
    const picker = widgets.find(w => w instanceof Gtk.DropDown &&
        Array.from({length:w.model.get_n_items()}, (_, i) => w.model.get_string(i)).some(s => s.includes('Parakeet')));
    if (!picker && attempts++ < 20) return GLib.SOURCE_CONTINUE;
    try {
        if (!picker) throw new Error('Model catalog not displayed');
        const names = Array.from({length:picker.model.get_n_items()}, (_, i) => picker.model.get_string(i));
        if (!names.some(s => s.includes('Nemotron'))) throw new Error('Missing Nemotron');
        const language = widgets.find(w => w instanceof Gtk.DropDown &&
            w.tooltip_text === 'Jazyk přepisu; auto = autodetekce');
        if (!language || language.visible) throw new Error('Hide language for monolingual model');
        picker.selected = names.findIndex(s => s.includes('Nemotron'));
        if (!picker.get_selected_item().string.includes('Nemotron')) throw new Error('Cannot select model');
        if (!language.visible || language.get_selected_item().string !== 'auto')
            throw new Error('Show languages with auto selected');
        const codes = Array.from({length:language.model.get_n_items()}, (_, i) => language.model.get_string(i));
        if (JSON.stringify(codes) !== '["auto","cs-CZ","en-US"]') throw new Error('Use server codes');
        language.selected = 1;
        if (language.get_selected_item().string !== 'cs-CZ') throw new Error('Select Czech');
        picker.selected = 0;
        if (language.visible) throw new Error('Hide after switching back');
        print(`PASS: model picker displays and selects ${JSON.stringify(names)}`);
    } catch (error) { failure = error; }
    window.close(); app.quit();
    return GLib.SOURCE_REMOVE;
});
await import('../app/main.js');
server.disconnect();
if (failure) throw failure;
