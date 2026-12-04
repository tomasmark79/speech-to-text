# Speech to Text

Rozšíření GNOME Shell s oknem pro živé místní titulky. Ikona titulků v panelu
otevře přepis mikrofonu, zvuku aplikace nebo audio souboru (běžící přepis
indikuje zeleně zvýrazněná ikona se zelenou tečkou). Rozpoznávání zajišťuje **Parakeet Unified EN 0.6B Q8_0 přes transcribe.cpp a Vulkan**, na nixon na Radeonu 780M.
WhisperLiveKit již není potřeba.

## Použití

1. Z panelu otevřete **Otevřít přepis audia**.
2. Ponechte adresu `ws://127.0.0.1:8123/asr` a vyberte **Model**. Výchozí je Parakeet pro angličtinu.
3. Vyberte mikrofon (`default`), audio soubor nebo **Zvuk aplikace** a klikněte na **Spustit**.
4. **Zastavit** ukončí vstup a počká na poslední text. Soubor skončí automaticky.

Přepis mění jen opravený nebo nový konec textu a automaticky sleduje poslední
titulky. Při posunu do historie drží místo; návrat dolů obnoví sledování.
Pod anglickým přepisem je druhé textové pole s českým překladem z místního
překladového API přes Ollamu (`http://127.0.0.1:5001/translate`, model
`translategemma:4b`). Volba **Překládat do češtiny**
je ve výchozím stavu zapnutá. Vypnutí skryje celé spodní pole a zruší překladové
požadavky; přepis běží dál. Volba se pamatuje. Po opětovném zapnutí se přeloží
aktuální přepis. Překlad běží odděleně, čeká na krátké ustálení slov, uchovává
hotové úryvky a při chybě API opakuje požadavek. Po zastavení dopřeloží závěr.
Každé textové pole má vlastní posun do historie.

Volba **Plovoucí titulky na ploše** zobrazí poslední úsek přepisu nebo českého
překladu přímo v GNOME Shellu: bílý text se stínem, bez pozadí, rámu a dalšího
okna. Zdroj vyberte vedle zaškrtávátka; české titulky vyžadují zapnutý překlad.
Zobrazuje se vždy jeden úsek o nejvýše dvou řádcích. Další úsek jej celý
nahradí na stejném místě, bez rolování a poskakování. Dělení upřednostňuje
konce vět a mezery mezi slovy. Čas na přečtení je podle délky 1,8–5 sekund;
není-li další text, poslední titulek zůstane. Při zapnutí nebo změně zdroje
se začne aktuálním úsekem, nikoli přehráváním celé historie.
Text přesuňte levým tlačítkem myši, i na jiný monitor. Poloha a volby se pamatují.
Posuvníky **Šířka titulků** (300–1800 px), **Velikost písma** (16–64 px),
**Krytí pozadí** (0–100 %), **Okraj rámečku** (4–40 px), **Zakulacení rohů**
(0–32 px) a volba **Barvy pozadí a textu** mění vzhled okamžitě a všechny
hodnoty se ukládají do GSettings. Text je vystředěný vodorovně i svisle.
Příliš dlouhé řádky se zmenší, aby se vešly do zvolené šířky; oblast titulků
nepřesáhne šířku monitoru.
Posuvník **Rychlost střídání** (0,5×–2×) poměrově upraví čas na přečtení.
Výchozí **1×** zachovává původní tempo; například **1,25×** zkrátí zobrazení
každého úseku o 20 %. Změna platí i pro právě zobrazený titulek, takže lze
postupně dohnat skluz bez přeskakování čekajících úseků. Nastavení se pamatuje;
po dohnání se můžete vrátit na 1×. Čekání na ustálení rozpoznávaných slov
zůstává stejné.
Při běžícím přepisu můžete ovládací okno zavřít (nebo minimalizovat): proces
pokračuje dál na pozadí a titulky zůstávají nad aplikacemi i videem na celé
obrazovce. Z ikony titulků v horní liště lze okno kdykoli znovu otevřít nebo
přepis na pozadí ukončit. Zavření okna po kliknutí na **Zastavit** ukončí celý
proces.
Vymazání textů vyčistí také titulky. Na zamčené obrazovce se nezobrazují.
Prostor kolem titulků zůstává průchozí pro myš; oblast textu slouží k přesouvání.
Rozšíření musí být zapnuté, samotné vývojové spuštění GTK aplikace nestačí.
Po aktualizaci části Shellu je potřeba odhlášení a přihlášení.

Místní překladové API pro nixon spouští uživatelská služba `translation-api.service`
z `services/translation-api.nix` nad místní Ollamou (`services/ollama.nix`,
výchozí model `translategemma:4b`). Poslouchá jen na loopbacku.

**Vymazat texty** vyčistí anglické i české pole a zruší rozpracovaný překlad.
Běžící poslech pokračuje od aktuálního místa; již vymazaná historie se nevrací.

Text lze označit a kopírovat. Nové spuštění vymaže předchozí přepis.
Zavření okna ihned ukončí záznam; pro dokončení posledních slov použijte Zastavit.

### Výběr modelu

Nabídka **Model** se načítá z místního serveru (`GET /models`). Tlačítko
**Obnovit modely** znovu načte katalog, například po změně adresy serveru.
Katalog nyní obsahuje Parakeet Unified EN 0.6B Q8_0 (`en`) a Nemotron 3.5
Streaming 0.6B Q8_0 ve dvou profilech: angličtina (`en-US`) a čeština (`cs-CZ`).
Automatický jazyk není v nabídce, protože při živém poslechu mohl zvolit nesprávný jazyk. Volba se pamatuje a při příštím spuštění má
přednost před výchozím modelem serveru. Během přepisu je výběr zamčený.

Server dostane identifikátor jako `/asr?model=parakeet-en` nebo `?model=nemotron` (angličtina) / `?model=nemotron-cs` (čeština).
Při změně uvolní předchozí model a načte vybraný na stejném pracovním vlákně,
bez restartu systemd. Audio začne proudit až po načtení; okno mezitím zobrazuje
stav načítání. Po zastavení, odpojení nebo chybě se model uvolní; další
spuštění ho znovu načte. Probíhající výpočet se před uvolněním bezpečně dokončí. Přepínání během
aktivní relace jiného klienta server odmítne. Klient může vybrat pouze položku
katalogu, nepředává cestu k souboru ani adresu ke stažení.

Katalog s pevnými cestami v Nix store vytváří modul `transcribe-captions.nix`
a předává jej serveru přes `--models`. Původní spuštění přes `--model` zůstává
podporované. Katalog obsahuje také **Whisper Large v3 · čeština · po úryvcích** (`whisper-cs`,
Q5_K_M). Nemá nativní streaming: server posílá běžnému dekodéru samostatné úryvky
nejvýše 5 sekund, nebo je uzavře po 0,8 sekundy nízké hlasitosti. Jde o odhad
pauzy z energie zvuku, nikoli neuronový detektor řeči. Velmi tichá řeč může být
vynechána; při souvislé řeči může pevná hranice rozdělit slovo. Ke zpoždění se
přičítá doba inference. Úryvky se nepřekrývají, závěr se dopíše po Zastavit.
Tento režim se v katalogu označuje `mode = "batch"`; nativní modely zůstávají
ve výchozím režimu `stream`. Cohere není v nabídce, protože nepodporuje češtinu.
Český překlad v okně nadále používá směr EN → CS; Nemotron rozpoznává i jiné
jazyky, ale automatické přepínání směru překladu zde není zapnuté.

Server je určený pro jednu aktivní relaci. Další spojení dostane srozumitelnou
chybu, aniž by přerušilo první přepis nebo uvolnilo jeho model.
Server i aplikace drží přepis pouze v paměti, neukládají audio ani text do logu.
Audio soubory se posílají tempem přehrávání.

### Zvuk aplikací bez Crosspipe

Spusťte například YouTube v Chromu. V okně přepisu vyberte **Zvuk aplikace**,
vyberte **Google Chrome** a stiskněte **Spustit**. Seznam se před nahráváním
obnovuje každé dvě sekundy přes `pw-dump`. Zobrazuje existující přehrávací streamy,
nikoli všechny spuštěné aplikace; pozastavený stream může v seznamu zůstat.
Více streamů stejné aplikace rozlišuje číslo (PipeWire object.serial).
PipeWire nemusí poskytovat název konkrétní karty prohlížeče.

`pw-record` odebírá přímo vybraný stream a převádí ho na PCM 16 kHz mono.
Přehrávání do původních reproduktorů/sluchátek pokračuje. Není potřeba měnit
výchozí zvukové zařízení, přesouvat aplikaci na jiný výstup ani ručně propojovat
porty. Zachytává se jeden stream, nikoli automaticky všechny karty Chromu.
Pokud aplikace stream zruší a vytvoří nový, zastavte přepis a vyberte nový stream;
klient nesmí automaticky přejít na mikrofon nebo jinou aplikaci.

Názvy vstupů včetně systémového zvuku: `pactl list short sources`.
Adresa a zdroj mikrofonu se ukládají do GSettings.

## NixOS na nixon

Službu definuje `~/.config/nixon/services/captions-transcription.nix`.
Balíček, server a jeho testy jsou v `~/.config/nixon/packages/transcribe-captions/`.
Knihovna i modely jsou připnuté revizí a kontrolním součtem.
Výchozí jazyk je `en`, backend Vulkan a čtyři CPU vlákna.
Služba poslouchá jen na loopbacku a spouští se po bootu bez načteného modelu.
`/health` vrací v klidu `model: null`; model se načte až při spuštění přepisu. Závislosti neobsahují PyTorch, NeMo ani WhisperLiveKit.

```bash
cd ~/.config/nixon
nix build path:.#checks.x86_64-linux.transcribe-captions
systemctl status captions-transcription
curl http://127.0.0.1:8123/health
journalctl -u captions-transcription -b -n 40 --no-pager
```

`/health` vrací backend a obsazenost. Po relaci log obsahuje délku audia
vs. čas jeho zpracování. Původní služby whisperlivekit a whisperlivekit-gpu
nejsou v konfiguraci hostu zapojené.

## Sestavení rozšíření

Závislosti: GNOME Shell 45–50, GJS, GTK 4, libsoup 3, FFmpeg s PulseAudio,
`glib-compile-schemas`, `gnome-extensions` a PipeWire nástroje `pw-dump`/`pw-record`.

```bash
./build.sh -r       # ZIP v dist/
./build.sh -ri      # sestavení a instalace pro aktuálního uživatele
```

Po první instalaci se odhlaste/přihlaste a zapněte rozšíření:
`gnome-extensions enable speech-to-text@digitalspace.name`.
Po úpravě aplikace stačí zavřít a znovu otevřít okno přepisu.
Vývojové spuštění: `gjs -m app/main.js` (nejprve zkompilujte schemas).

## Protokol a testy

- `extension.js`: indikátor panelu a spuštění aplikace.
- `subtitles.js`: přesouvatelné titulky přímo v GNOME Shellu; text přijímá přes session D-Bus.
- `app/main.js`: GTK okno a výběr vstupu.
- `app/transcript.js`: aktualizace textu a stabilní posun.
- `app/client.js`: WebSocket a životní cyklus FFmpeg.
- `app/protocol.js`: PCM argumenty a textové snapshoty.
- `app/pipewire.js`: seznam jednotlivých přehrávacích streamů aplikací.

WebSocket `/asr` zahájí server zprávou
`{"type":"config","useAudioWorklet":true}`. Klient posílá binární PCM s16le,
16 kHz, mono; každý rámec musí obsahovat celé vzorky, nejvýše 32 000 bajtů.
Prázdný binární rámec ukončuje audio. Server vrací celé snapshoty
`{"lines":[{"text":"…"}]}`, po posledním textu `{"type":"ready_to_stop"}`.
Chyba má tvar `{"type":"error","error":"…"}`.

```bash
gjs -m tests/models.js              # katalog a parametr modelu
gjs -m tests/subtitles.js           # dva řádky, časování, opravy a Unicode
gjs -m tests/translation.js         # cache, opravy, výpadek a vypnutí překladu
gjs -m tests/bilingual-live.js /cesta/rec.wav  # skutečný přepis i místní překlad
gjs -m tests/pipewire.js            # seznam aplikací a argumenty zachytávání
gjs -m tests/client.js              # mock server + skutečný FFmpeg
gjs -m tests/transcript.js          # GTK; vyžaduje grafickou relaci nebo Xvfb
gjs -m tests/live.js /cesta/rec.wav  # skutečný model a lokální server
gjs -m tests/live.js --application 123  # 25 sekund ze streamu s object.serial 123
```

Testy serveru se spouštějí při sestavení Nix balíčku. Pokrývají PCM převod,
dokončení textu, opakované relace, obsazený server, vadný vzorek a odpojení
během inference. Textová kvalita a rychlost vyžadují test se skutečným modelem.

Autor: Tomáš Mark. Licence rozšíření GPL-3.0-or-later. Model a transcribe.cpp
mají vlastní licence. URL v metadatech je připravená pro budoucí repozitář;
sestavení nic nepublikuje.

## Model a jazyk

Nabídka modelů a jazykových kódů se načítá ze serverového `/models`. Vedle
vícejazyčného modelu se zobrazí výběr jazyka; `auto` znamená autodetekci.
U jednojazyčného modelu se výběr skryje. Jazyk se předává serveru při spuštění
přepisu a během přepisu nelze měnit model ani jazyk.
