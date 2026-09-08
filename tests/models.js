import Gio from 'gi://Gio';
import Soup from 'gi://Soup?version=3.0';
import {loadModels, modelUrl, modelLanguages} from '../app/models.js';
function assert(value, message) { if (!value) throw new Error(message); }
assert(modelUrl('ws://localhost/asr?model=old&x=1', 'new') === 'ws://localhost/asr?x=1&model=new', 'Replace model while preserving other query params');
assert(modelUrl('ws://localhost/asr', 'a&b').endsWith('model=a%26b'), 'Encode identifiers');
assert(modelUrl('ws://localhost/asr?model=old&language=cs-CZ&x=1', 'new', 'auto') ===
    'ws://localhost/asr?x=1&model=new&language=auto', 'Replace model and language');
assert(!modelUrl('ws://localhost/asr?language=cs-CZ', 'new').includes('language='), 'Drop stale language');
assert(JSON.stringify(modelLanguages({languages:['auto', 'cs-CZ', 'en-US']})) ===
    '["auto","cs-CZ","en-US"]', 'Use server language codes');
assert(JSON.stringify(modelLanguages({language:'en'})) === '["en"]', 'Legacy catalog fallback');
const server = new Soup.Server();
server.add_handler('/models', (_server, message) => {
    message.set_status(200, null);
    message.set_response('application/json', Soup.MemoryUse.COPY, JSON.stringify({default:'a', models:[{id:'a', name:'Test'}]}));
});
server.listen_local(0, Soup.ServerListenOptions.IPV4_ONLY);
try {
    const result = await loadModels(`ws://127.0.0.1:${server.get_uris()[0].get_port()}/asr`, new Gio.Cancellable());
    assert(result.models[0].id === 'a', 'Fetch server catalog');
    print('PASS: model catalog and WebSocket model parameter');
} finally { server.disconnect(); }
