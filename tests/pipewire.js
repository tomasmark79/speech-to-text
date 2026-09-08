// SPDX-License-Identifier: GPL-3.0-or-later
import Gio from 'gi://Gio';
import {applicationStreams, listApplications} from '../app/pipewire.js';
import {audioArguments} from '../app/protocol.js';
function assert(value, message) { if (!value) throw new Error(message); }
function node(serial, mediaClass, name) {
    return {type: 'PipeWire:Interface:Node', info: {props: {
        'object.serial': serial, 'media.class': mediaClass, 'application.name': name,
    }}};
}
const streams = applicationStreams([
    node(123, 'Stream/Output/Audio', 'Google Chrome'),
    node(124, 'Stream/Output/Audio', 'Google Chrome'),
    node(125, 'Stream/Input/Audio', 'Microphone capture'),
    node(126, 'Audio/Sink', 'Speakers'),
    node(undefined, 'Stream/Output/Audio', 'Invalid'), {},
]);
assert(streams.length === 2, 'Only identifiable playback streams');
assert(streams[0].serial !== streams[1].serial, 'Keep distinct streams of one application');
assert(streams[0].label.includes('Google Chrome'), 'Readable application label');
const args = audioArguments({applicationSerial: '123'});
assert(args[0] === 'pw-record' && args[args.indexOf('--target') + 1] === '123', 'Capture selected serial');
assert(args.includes('--raw') && args.includes('16000') && args.includes('s16'), 'Raw PCM for server');
assert(args.some(a => a.includes('node.dont-fallback = true')), 'Never fall back to microphone');
let rejected = false;
try { audioArguments({applicationSerial: '--help'}); } catch (_) { rejected = true; }
assert(rejected, 'Reject malformed target');
assert(audioArguments({source: 'default'})[0] === 'ffmpeg', 'Keep microphone support');
assert(audioArguments({file: '/tmp/file.wav'}).includes('/tmp/file.wav'), 'Keep file support');
assert(Array.isArray(await listApplications(new Gio.Cancellable())), 'Read actual PipeWire registry');
print('PASS: PipeWire discovery, stream identity and capture arguments');
