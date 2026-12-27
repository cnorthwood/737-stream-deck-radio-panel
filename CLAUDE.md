# Stream Deck + radio and transponder panel for the PMDG 737

A Stream Deck plugin that tunes the radios and works the transponder on PMDG's native MSFS 2024 737. The point of it is the UX: large, readable frequencies, and a separate dial for MHz and kHz with no tapping to switch between them.

## Status

Step 1 is done: on 22 December 2026 every function was read and written on the real aircraft (737-800 package 4.0.76). Step 2 is done: the skeleton plugin runs on the device. Step 3 is done: all seven keys and both strip modes work against a fake sim, and the owner approved the feel on the device. Step 4 is done: the whole panel controls the real aircraft, and it recovers after going to the menu and loading the 737 again. Step 5 is done: the owner has tested a clean install, and the mode knob is followed at once in a new cockpit. The licence acceptance step works on the device. The owner has flown with it, and version 1.0.0 is tagged. **Next: the owner makes the repo public and uploads it to flightsim.to.** Items marked "unverified" have not been tried against the sim.

## Commands

- `npm test` and `npm run typecheck` need no sim.
- `npm run sim-test -- --read-only` reads every value and changes nothing.
- `npm run sim-test` changes the squawk, transponder mode and frequencies, then restores them. **Only the owner runs this**, parked and off VATSIM. `--only transponder|vhf|nav` picks sections and can be repeated. Output is saved to `sim-test.log`.
- `npm run build` bundles the plugin into `io.github.cnorthwood.737-stream-deck-radio-panel.sdPlugin/bin`, and `npm run validate` checks its manifest.
- `npx streamdeck restart io.github.cnorthwood.737-stream-deck-radio-panel` loads a new build. It only works because developer mode is on (`npx streamdeck dev`). Without it, the command reports success and does nothing. After adding an action to the manifest, quit and reopen the Stream Deck app.
- `npm run pack` builds the installer into `dist`. Before opening it on this PC, remove the development link with `npx streamdeck unlink io.github.cnorthwood.737-stream-deck-radio-panel`, because the link points into this repo.
- After exporting a new profile over the one in `profiles`, run `npm run clean-profile`. It removes the ID of the owner's Stream Deck, and a test fails if the ID is there.
- Pushing a tag such as `v0.1.0` makes `.github/workflows/release.yml` test, build and attach the installer to a **draft** release, with a zip of it for flightsim.to, which does not accept `.streamDeckPlugin` files. The tag sets the plugin's version. Only the owner publishes the draft.
- The plugin's own log is in the `logs` folder of the `.sdPlugin` folder.
- Node comes from `fnm`, which may not be on PATH in an agent's shell. It runs the TypeScript directly, so there is no build step.

## Working agreements

- The owner is an experienced engineer who is new to Stream Deck plugins and SimConnect, and wants to learn how this works. Explain those two in detail, and skip general programming basics.
- Propose a short plan and wait for agreement before larger pieces of work.
- Use descriptive variable names, never single letters.
- Comment only a non-obvious why.
- PR descriptions cover the behaviour change and why it matters, not the code changes.
- British English.

## Behaviour

### Keys

| | 1 | 2 | 3 | 4 |
|---|---|---|---|---|
| Top | VHF 1 | VHF 2 | NAV 1 | NAV 2 |
| Bottom | Squawk | Mode | IDENT | spare |

VHF 3 is deliberately left out, with NAV 2 in its place.

- Radio keys choose which radio is being tuned. They never change which radio transmits.
- Mode, short press: STBY goes to ALT RPTG OFF, then it alternates between TA/RA and ALT RPTG OFF. From XPNDR or TA ONLY, it goes to TA/RA.
- Mode, long press: STBY from any position.

### Strip and dials, radio mode

| Dial 1 | Dial 2 | Dial 3 | Dial 4 |
|---|---|---|---|
| STANDBY `124.` | `880` | ACTIVE `121.` | `350` |
| turn: MHz | turn: kHz | turn: nothing | turn: nothing |

- The frequency text size in `src/streamDeck/drawings.ts` is approved by the owner on the device. Do not shrink it.
- Standby and active are the same large size, with different colours as well as labels.
- Pressing any dial swaps active and standby.
- VHF 1 is selected at startup. Values show as dashes until the sim sends them.
- The strip says `WAITING FOR MSFS` or `LOAD THE PMDG 737` when there is nothing to control, and Mode says `NO DATA` when PMDG sends none.
- On first use, dials 1 and 2 open PMDG's licence and dials 3 and 4 accept it. Nothing connects to the sim until then (`src/sim/licensedSim.ts`). Acceptance is kept in Stream Deck's global settings. The licence is opened from the user's own PMDG installation, so that the repo needs no copy.
- If the sim still has a different value after the user stops, the affected keys and dials show Stream Deck's warning triangle.
- VHF kHz: careful clicks move one channel, and quick spins move in 25 kHz steps. The threshold is in `src/core/turnSpeed.ts`.

### Strip and dials, squawk mode

- One large digit above each dial, 0 to 7 only.
- Every click is sent to the sim immediately, like the real panel. There is no draft.
- Pressing a dial does nothing.

## Architecture

```
Keys, dials, strip <-> Stream Deck app <-WebSocket-> plugin (Node/TypeScript) <-SimConnect-> MSFS <-> PMDG
```

- Each dial action owns a 200 x 100 px slice of the strip. No action can own the whole strip, so the same action sits in all four slots and each instance draws its slice from one shared mode in the plugin.
- `src/core` is plain TypeScript, `src/streamDeck` holds the actions and SVG drawings, and `src/sim` talks to the sim.
- The plugin UUID in `manifest.json` is final. Changing it breaks keys that users have already placed.
- Keep mode, channel stepping and squawk logic as plain TypeScript with no Stream Deck or SimConnect imports, so it can be unit tested.
- The sim's replies lag behind fast dial turns. Show the local value at once, then reconcile with the sim after the dial stops (`src/core/reconciledValue.ts`).
- `Panel` sends `Command`s and receives `Reading`s. `src/sim/simSession.ts` turns them into SimConnect events and values, keeps trying to connect, and does nothing unless a PMDG 737 is loaded.
- `test/plugin.test.ts` runs the plugin as its own process and plays the part of the Stream Deck app. **Tests must use `test/fakeSim.ts`, never `src/plugin.ts`,** which would control the owner's cockpit if the sim is running.
- `scripts/build.ts` keeps `node-simconnect` and its dependencies outside the bundle, in `bin/node_modules`, because of its LGPL licence.
- Run on native Windows, not WSL.
- Elgato's getting-started guide asks for Node.js 24+ and Stream Deck 7.1+: https://docs.elgato.com/streamdeck/sdk/introduction/getting-started

## Sim interface

Standard SimConnect events, documented at https://docs.flightsimulator.com/msfs2024/html/6_Programming_APIs/Key_Events/Aircraft_Radio_Navigation_Events.htm

| Function | Event | Parameter |
|---|---|---|
| VHF standby | `COM_STBY_RADIO_SET_HZ`, `COM2_STBY_RADIO_SET_HZ` | Hz |
| NAV standby | `NAV1_STBY_SET_HZ`, `NAV2_STBY_SET_HZ` | Hz |
| Swap | `COM1_RADIO_SWAP`, `COM2_RADIO_SWAP`, `NAV1_RADIO_SWAP`, `NAV2_RADIO_SWAP` | none |
| Squawk | `XPNDR_SET` | BCO16 |
| Transponder mode | PMDG's `EVT_TCAS_MODE` | position, 0 to 4 |
| IDENT | PMDG's `EVT_TCAS_IDENT`. `XPNDR_IDENT_ON` had no effect | left click, then left release |

Read frequencies, squawk and IDENT from the standard SimVars, and transponder mode from PMDG's data. Replies took 5 to 70 ms.

PMDG SDK, checked against the header installed with the 737-800, package 4.0.76. The code reads these from that header at run time (`src/sim/pmdgHeader.ts`).

| Item | Value |
|---|---|
| `THIRD_PARTY_EVENT_ID_MIN` | `0x11000` (69632) |
| `EVT_TCAS_MODE` | min + 800 = 70432 |
| `EVT_TCAS_IDENT` | min + 806 = 70438 |
| `XPDR_ModeSel` (byte in `PMDG_NG3_Data`) | 0 STBY, 1 ALT RPTG OFF ... 4 TA/RA |
| Data area | `PMDG_NG3_Data`, ID `0x4E473331`, definition `0x4E473332` |
| Control area | `PMDG_NG3_Control`, ID `0x4E473333`, definition `0x4E473334`, two uint32s: event, parameter |
| Mouse wheel flags | up `0x00004000`, down `0x00002000` |

- An event parameter below 8192 is a switch position. Larger values are mouse flags.
- PMDG zeroes the control area once it has handled a command. Wait for that before writing another.
- PMDG events can be sent by mapping a client event to the name `#<event id>`, or by writing to the control area.
- Reading PMDG data needs `EnableDataBroadcast=1` under `[SDK]` in PMDG's options file. On this PC it is already on, in `%APPDATA%\Microsoft Flight Simulator 2024\WASM\MSFS2024\pmdg-aircraft-738\work\737_Options.ini`. Back it up and ask before editing it.
- Work out the offset of `XPDR_ModeSel` from the installed header, allowing for C struct alignment, not from a hard-coded number. In 4.0.76 it is byte 612 of 916.
- The cockpit model animates the mode knob from `L:switch_800_73X`. Use it only to diagnose stale PMDG data.
- Recognise the aircraft by the `AircraftLoaded` path. The `TITLE` SimVar is only the variant, such as `737-800 PAX SSW SC`.
- With the battery off, the radios can still be tuned, but IDENT is refused.
- PMDG's data area does not exist until the 737 has loaded. If the plugin connects before that, SimConnect rejects one-off reads of it with `ILLEGAL_OPERATION`. `refreshPmdg` keeps asking until data arrives.
- Known quirk, accepted by the owner: at the main menu the panel still shows the last flight, because MSFS still reports the 737 as loaded, with its old values. Measured there: `CAMERA STATE` 32, `Pause_EX1` 8, and no PMDG data. What those values mean, and how they compare with a flight, has not been checked.

### Channels

- VHF: from 118 MHz to just under 137 MHz. The last two digits of a valid channel name are 00, 05, 10, 15, 25, 30, 35, 40, 50, 55, 60, 65, 75, 80, 85 or 90.
- An 8.33 kHz channel name is not its exact frequency. Always send the channel name: 124.885 goes as 124885000 Hz. The sim returns what it was sent, and the cockpit shows the exact frequency as a wrong-looking 124.883.
- NAV: 108.00 to 117.95 MHz in 50 kHz steps.

## Risks

The three original risks did not occur in the step 1 test:

1. **Transponder mode.** Direct position, mouse wheel and control area all worked. Use the direct position: it reaches any mode in one event.
2. **PMDG data not updating.** It updated on every change. It also recovered after reloading the aircraft. The log also shows the plugin noticing MSFS quit, and connecting to one that started later. Report describing the problem: https://devsupport.flightsimulator.com/t/issues-with-simconnect-data-areas/13973
3. **NAV standby.** Reading, setting and swapping all worked through the standard SimVars and events, and matched the panel.

## Plan

1. **Test script, no Stream Deck. Done.** With the 737 loaded and powered, read and write every function above, transponder mode first. Print expected and actual values, and restore the original values at the end.
2. **Skeleton plugin.** One key and one dial with fake data.
3. **Core logic.** Modes, channel stepping and squawk editing, with unit tests.
4. **Join them up.** VHF 1 end to end, then VHF 2, NAV and the transponder.
5. **Polish.** Strip design, reconnecting after a sim restart, a bundled profile, docs.

## Publishing

- Licence: Apache 2.0, with `LICENSE` from the first commit.
- Make the GitHub repo public once VHF 1 works end to end. Consider flightsim.to after a few real flights, and check its upload rules first.
- Never commit PMDG's header or other PMDG files. Read the header from the user's own installation.
- PMDG's SDK terms (in `PMDG_737_MSFS_SDK.pdf`, next to the header) require users to be shown its EULA and accept it, at install or first run. They limit use to private, non-commercial entertainment and allow control of the aircraft only through the SDK's methods. Before going public, ask PMDG whether standard events such as `COM1_RADIO_SWAP` are allowed, and check the terms against Apache 2.0.
- Other terms to settle with PMDG: the bundled EULA only allows use with Prepar3D, add-ons for other simulators need written permission (clause 1s), and a product that modifies PMDG's `.ini` files must go to PMDG for checking first (clause 1r). The plugin must therefore never edit `737_Options.ini` itself.
- The repo is private at https://github.com/cnorthwood/737-stream-deck-radio-panel until the owner decides otherwise. No reports were found of PMDG acting against free SDK tools, and other tools show the licence as we do. Asking PMDG is optional.
- `node-simconnect` is LGPL 3.0. Include its licence and ship it as a separate, replaceable module, not bundled into the plugin's file.

## References

- Elgato SDK, dials and strip: https://docs.elgato.com/streamdeck/sdk/guides/dials
- Elgato SDK, bundled profiles: https://docs.elgato.com/streamdeck/sdk/guides/profiles
- `node-simconnect`: https://github.com/EvenAR/node-simconnect
- `streamdeck-fs2024`, MIT, same stack, no PMDG support: https://github.com/qfan/streamdeck-fs2024
- PilotsDeck, MIT, sends PMDG events: https://github.com/Fragtality/PilotsDeck
