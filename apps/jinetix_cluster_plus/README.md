# Cluster Plus · Experimental

A Jinetix positioning tool for the KOMBI4 panel. Requires Cluster renderer 0.11.10 or later from [robertnisipeanu/idrive-apps](https://github.com/robertnisipeanu/idrive-apps) with the panel slot already available. This app does not change slot configuration, ECU coding, or the redline. The vehicle interface is unverified.

## Position a readout

1. Park safely. Open Position and wait for a current zero-speed reading. Select Next readout and Preview sample. Only the selected sample is simulated. It expires after 30 seconds without adjustment and stops when leaving the screen, losing the speed signal, or moving.
2. Move with the four arrows. Step cycles through 1, 5 and 10 pixels and also applies to text size. Keep warnings, native readouts and navigation clear. Live labels and previews can use the lower strip. Check the longest label while parked before enabling it. All labels must fit within the panel. The preview cannot detect all native obstructions.
3. Adjustments save automatically. Photograph Coordinates while parked. The origin is the upper left, with positive X right and positive Y down. Use Align to cycle between center, left and right for each readout. X anchors the selected edge or center on the 1920 × 720 panel. Y stays centered.
4. Run `npm run cluster` on the Mac, open [Layout Studio](http://127.0.0.1:7318/), select the matching profile and click Car coordinates. Enter the rows from the photo, apply and export the layout. Changes on the Mac do not automatically update the vehicle.

## Live display

Drive mode, oil and coolant temperature use read-only vehicle signals. Choose Enable readout to start live output immediately. Start overlays resumes saved readouts after stopping. Diagnostics shows each signal, raw input, live value and renderer state. A submitted layer does not guarantee visibility. Verify all positions and values while parked before enabling Settings → Start overlays with vehicle. The startup preference takes effect on the next app launch, independently of the current session. The platform launches the app at startup even when this switch is off. With the switch off, the overlay service remains idle until requested. Stop overlays ends the current session. Turn the startup switch off to keep it off next time.

On a supported 5D55 MHD tune, enable Ethanol for the sensor percentage followed by the active percentage in parentheses (E40 (38), or E40 if active data is unavailable), MHD Active for the ethanol percentage used by the tune, or Map slot for the selected multi-map slot (MAP 1–4). Each is optional. A single-map tune, unsupported software or missing data leaves the slot blank. Boost remains preview-only.

Cluster Plus shares the Flex Fuel MHD reader and works independently. Enabling ethanol sets up a temporary diagnostic identifier. Map-only operation skips that setup. The app never switches maps. Polling continues in the background while the session is running. Stop overlays and disable automatic startup before flashing or servicing the DME. Avoid running other diagnostic polling apps simultaneously.

SPORT uses red, COMFORT uses yellow and ECO PRO uses blue, including their variants. Other readings use white Barlow SemiBold. Saved positions and alignment override the defaults.

## Offline checks

From the repository root run `python3 kit/tools/build.py --preview-only jinetix_cluster_plus`, then `node kit/tools/test_cluster_plus.js`, `node kit/tools/test_cluster_mhd.js` and `python3 kit/tools/test_store.py`. The mock renderer verifies outgoing messages only. Real panel presentation, signal mappings, device startup and sleep behavior need hardware verification.

[Panel reference and M-cluster limitations](https://github.com/Hyperionism/idrive7-cockpit-plus/blob/main/README_EN.md) · [Renderer client reference](https://github.com/Hyperionism/idrive7-cockpit-plus/blob/main/vendor/cauliflowermossgrape-idrive7-apps/apps/redline/cluster_render_client.js)
