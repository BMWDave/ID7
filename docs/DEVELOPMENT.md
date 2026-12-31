# Developing iDrive 7 apps

Flex Fuel uses the app ID `jinetix_flex_fuel`. Use the `jinetix_` prefix for new apps and match each directory name to its app ID.

## Jinetix app icons

Use the shared graphite tile and three slanted bars in `kit/tools/jinetix_icons.js`. Draw one white symbol with blue accents, centered at (70, 61) within x=26–114 and y=17–105. Keep strokes near 8 px so the silhouette survives smaller launcher views. For short marks like FLEX, use bold custom lettering with at least 11 px of horizontal padding.

Register the drawing with `tile(draw)` under a unique `jinetix-` glyph name and set the same `iconGlyph` in the app manifest. Generate and check in the 140 × 140 PNG for Store discovery and the iDrive launcher. For Flex Fuel, run

```sh
node kit/tools/make_icon.js jinetix-flex-fuel apps/jinetix_flex_fuel/icon.png
```

## Interactive Mac simulator

From the repository root, run `npm run emulator` with Node.js 18+ and Python 3.9+. Open [the local simulator](http://127.0.0.1:7317). No npm install, SDK or vehicle is needed. Stop it with Control-C.

Click a tab or a control in the display. Use the arrow keys or scroll over the dial to move focus, Enter to select, and Escape to return. Change CAN, Active and tank level under Fuel inputs. Use App settings for blend targets, units and fuel properties. Try disconnecting and reconnecting on the Source page.

This runs Flex Fuel with the kit's software renderer and a simulated MHD transport. The 17.2 US gal (65 L) capacity is an editable example. It does not emulate BMW firmware, GPS, engine loads or native controller timing. All tabs share one local session. Reset and edits to the app's JavaScript or manifest start a fresh preview with temporary data. Run `npm run test:emulator` to check navigation and simulated inputs.

## Tests and builds

Use Python 3.9+ and Node.js 18+ from the repository root.

```sh
python3 kit/tools/build.py --preview-only jinetix_flex_fuel
node kit/tools/test_flex_fuel.js
node kit/tools/test_eca.js
node kit/tools/test_sources.js
npm run test:emulator
python3 kit/tools/test_store.py
```

Simulated screens appear in `dist/jinetix_flex_fuel/simulated/`. For a private installable build, supply your own compatible SDK under `oap-sdk/` and omit `--preview-only`. Keep SDK files and generated packages private.

## MGU Store publication

Publish the source tree using the [MGU Store repository layout](https://github.com/robertnisipeanu/mgu-store/blob/main/docs/PUBLISHING.md). The Store supplies the SDK on the head unit. Keep the build’s shared file list in sync with its inputs. The Store test builds in a temporary directory with a dummy SDK and checks the archive layout only.

Before release, review the tracked files for credentials and proprietary files, run the checks above, and verify discovery, dependencies, installation and readings on a parked vehicle. Bump the app version for updates. Never attach local installation archives to releases.

## Upstream references

Based on the [MGU App Kit](https://github.com/cauliflowermossgrape/idrive7-apps/tree/0a5f8bb27199cd17b13198de098e7e539512096f) and StepwiseCord804's Flex Fuel app. MHD protocol and polling by [Alex Perea](https://github.com/alexpereap/pereaperformance-idrive7-apps/tree/d78239a80e047dbdf02331c13efeae89b9d4b2f9/apps/perea_mhd_flex). See the [kit license](../LICENSE), [app license](../apps/jinetix_flex_fuel/LICENSE), [MHD notice](../apps/jinetix_flex_fuel/NOTICE) and bundled font notices.
