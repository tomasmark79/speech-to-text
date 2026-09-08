// Run with: xvfb-run -a gjs -m tests/transcript.js
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk?version=4.0';
import {Transcript} from '../app/transcript.js';

Gtk.init();
const window = new Gtk.Window({default_width: 400, default_height: 250});
const view = new Gtk.TextView({wrap_mode: Gtk.WrapMode.WORD_CHAR});
const scroll = new Gtk.ScrolledWindow({child: view});
window.set_child(scroll);
const captions = new Transcript(view, scroll);
const adjustment = scroll.get_vadjustment();
const loop = new GLib.MainLoop(null, false);
const pause = () => new Promise(resolve => GLib.timeout_add(GLib.PRIORITY_DEFAULT, 100, () => {
    resolve();
    return GLib.SOURCE_REMOVE;
}));
function assert(condition, message) {
    if (!condition)
        throw new Error(message);
}
async function test() {
    window.present();
    await pause();
    let text = Array.from({length: 100}, (_, i) => `Řádek ${i}: české titulky 🎤`).join('\n');
    captions.update(text);
    await pause();
    assert(Math.abs(adjustment.value - captions.bottom()) < 1, 'Initial text must follow bottom');
    for (let i = 0; i < 5; i++) {
        text += `\nDalší věta ${i}`;
        captions.update(text);
        await pause();
        assert(Math.abs(adjustment.value - captions.bottom()) < 1, 'Appended captions must follow bottom');
    }
    adjustment.value = 200;
    const position = adjustment.value;
    const begin = view.buffer.get_iter_at_offset(10);
    const end = view.buffer.get_iter_at_offset(20);
    view.buffer.select_range(begin, end);
    captions.update(text + '\nNový text');
    await pause();
    assert(Math.abs(adjustment.value - position) < 1, 'Reading history must preserve scroll position');
    assert(view.buffer.get_has_selection(), 'Unchanged selection must survive updates');
    adjustment.value = captions.bottom();
    captions.update(text + '\nOpravený text 🎤 ano');
    await pause();
    assert(Math.abs(adjustment.value - captions.bottom()) < 1, 'Returning to bottom must resume following');
    captions.update(text + '\nOpravený text 🎤 ne');
    assert(view.buffer.text === text + '\nOpravený text 🎤 ne', 'Unicode suffix edits must preserve text');
    captions.reset();
    await pause();
    assert(view.buffer.text === '' && adjustment.value === 0, 'Reset must clear text and scroll');
    print('PASS: caption following, history, selection, Unicode correction and reset');
}
let failure;
test().catch(error => { failure = error; }).finally(() => {
    window.destroy();
    loop.quit();
});
loop.run();
if (failure)
    throw failure;
