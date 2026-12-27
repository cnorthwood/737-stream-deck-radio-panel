# 737 Radio Panel for Stream Deck +

Tunes the radios and works the transponder on PMDG's 737 in Microsoft Flight Simulator 2024. Frequencies are large enough to read at a glance, and MHz and kHz each have their own dial.

| On the Stream Deck + | In the cockpit |
|---|---|
| ![A Stream Deck + with keys for VHF 1, VHF 2, NAV 1, NAV 2, squawk, mode and IDENT. The strip above the dials shows 121.700 standby and 121.850 active.](images/stream-deck.jpg) | ![The 737's radio and transponder panels, showing the same VHF 1 frequencies and squawk code.](images/cockpit.jpg) |

This is an unofficial project. It is not made or endorsed by PMDG, Elgato or Microsoft. For flight simulation only.

**PMDG's licence limits this plugin to private, non-commercial entertainment.** It must not be used for training, or by a business.

## What you need

- A Stream Deck +, with Stream Deck 7.1 or later, on Windows
- Microsoft Flight Simulator 2024
- PMDG's 737 for MSFS 2024. Only the 737-800 has been tested.

## Setting up

1. Download the `.streamDeckPlugin` file from the latest release and open it. Stream Deck offers to install a ready-made profile with every key and dial in place. To lay it out yourself instead, find **737 Radio Panel** in the action list, and put **Panel dial** on all four dials.
2. Turn on PMDG's data output, which the Mode key needs. Close the simulator, then open this file in a text editor. The path is for the 737-800:

   ```
   %APPDATA%\Microsoft Flight Simulator 2024\WASM\MSFS2024\pmdg-aircraft-738\work\737_Options.ini
   ```

   Make a copy of it first. Then make sure that it contains these lines, without adding a second `[SDK]` section if there is one already:

   ```ini
   [SDK]
   EnableDataBroadcast=1
   ```

3. Read and accept PMDG's licence, which their terms require. Press dial 1 or 2 to open their SDK manual from your own installation; the licence is at the end. Then press dial 3 or 4 to accept. You only do this once, and the panel does nothing until you have.
4. Load the 737. The panel connects by itself, whichever program you start first.

## Using it

### Keys

| Key | What it does |
|---|---|
| VHF 1, VHF 2, NAV 1, NAV 2 | Chooses the radio that the dials tune. It does not change which radio you transmit on. |
| Squawk | Puts the squawk code on the dials. |
| Mode | Short press: from STBY to ALT OFF, then between TA/RA and ALT OFF. From XPNDR or TA ONLY, it goes to TA/RA. Hold for STBY. |
| IDENT | Sends an ident. The key is lit while the ident is active. |

### Dials

| | Dial 1 | Dial 2 | Dial 3 | Dial 4 |
|---|---|---|---|---|
| Radio, turn | Standby MHz | Standby kHz | | |
| Radio, press | Swap | Swap | Swap | Swap |
| Squawk, turn | 1st digit | 2nd digit | 3rd digit | 4th digit |

Dials 3 and 4 show the active frequency. On VHF, turn the kHz dial slowly for every 8.33 kHz channel, or quickly to move in 25 kHz steps.

Every change goes to the aircraft straight away.

## If something looks wrong

| What you see | What it means |
|---|---|
| `READ LICENCE` | PMDG's licence has not been accepted yet. See step 3 above. |
| `NOT FOUND` | PMDG's SDK manual is not where the 737 installs it. The log says where the plugin looked. |
| `WAITING FOR MSFS` | The simulator is not running, or the plugin cannot find PMDG's SDK header. The log says which. |
| `LOAD THE PMDG 737` | A different aircraft is loaded. The panel leaves it alone. |
| `NO DATA` on the Mode key | Normal at the main menu and while the 737 loads. If it stays in the cockpit, PMDG's data output is off. See step 2 above. |
| A yellow warning triangle | The aircraft did not do what you asked. IDENT does this when the aircraft has no power. The radios can still be tuned without power. |
| The last flight's values at the main menu | Expected. The simulator still reports the 737 as loaded. |

The log is in the `logs` folder inside the plugin's folder.

## Developing

You need Node.js 24 or later.

```
npm install
npm test
npm run build
npx streamdeck dev
npx streamdeck link io.github.cnorthwood.737-stream-deck-radio-panel.sdPlugin
```

`npm run pack` builds the installer into `dist`. Pushing a tag such as `v1.2.3` does the same on GitHub, and attaches the installer to a draft release.

After a change, run `npm run build`, then `npx streamdeck restart io.github.cnorthwood.737-stream-deck-radio-panel`.

The tests use a fake simulator. `npm run sim-test` changes settings in the real cockpit and then puts them back, so only run it while parked and offline.

## Licence

[Apache 2.0](LICENSE) covers this project's own code. Using it with PMDG's 737 is also subject to PMDG's licence. The plugin uses [node-simconnect](https://github.com/EvenAR/node-simconnect), which is under LGPL 3.0 or later. It ships as a separate copy in `bin/node_modules`, with its licence, so that you can replace it. No PMDG files are included: the plugin reads the SDK header from your own installation.
