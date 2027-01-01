# Cluster Plus

Cluster Plus by Jinetix adds configurable readouts and shift lights to the BMW iDrive 7 instrument cluster. Choose what to display, position it while parked and save the layout on the head unit.

## Get started

1. On a rooted iDrive 7 head unit, add `BMWDave/ID7` to [MGU Store](https://github.com/robertnisipeanu/mgu-store) and install **Cluster Plus**. You need a compatible KOMBI4 cluster, [cluster-render](https://github.com/robertnisipeanu/idrive-apps) 0.11.10 or later and an available panel slot. The app leaves the vehicle coding and slot configuration unchanged.
2. Park and open **Position**. Choose **Next readout** and **Preview sample**. Use the arrows to move the sample. **Step** cycles through 1, 5 and 10 pixels. Check that gauges, warnings and navigation remain visible.
3. Select **Enable readout** for live data. **Stop overlays** ends the current session. **Start overlays** resumes your enabled readouts.
4. Once you have checked the layout, turn on **Settings → Start overlays with vehicle** if you want the overlays to resume at the next app launch. Otherwise the app starts idle.

Previews end after 30 seconds without adjustment, when you leave the screen, or when the car moves or loses its zero-speed signal. A preview uses sample data. Open **Diagnostics** to check the actual signal and renderer status. The cluster can obscure a layer even if the renderer accepts it.

## Readouts

| Readout | What you see |
| --- | --- |
| Drive mode | Red for Sport, yellow for Comfort and blue for Eco Pro. In **Labels**, select a mode, edit up to 20 characters, preview and save before switching modes. |
| Ethanol | On supported 5D55 MHD tunes, **E40 (38)** means 40% measured and 38% used by the tune. The second value appears only when available. Flex Fuel can be installed separately. |
| Coolant and oil | **C** indicates coolant and **O** indicates oil. Choose °F or °C in Settings. |
| Boost | A 0–30 psi bar. Enable **Show boost value beside psi** for a numeric reading. Diagnostics shows the source and raw pressure in kPa. |
| Exhaust flap | Green indicates an open command and gray a closed command. The icon can lag behind the sound of the flap. It cannot confirm mechanical position. |

**Before flashing or servicing the DME**, stop overlays and turn off automatic startup. Avoid running multiple diagnostic polling apps at once. Ethanol monitoring uses a temporary diagnostic identifier and continues in the background during a live session.

## Shift lights

Use **Shift Lights → Preview sweep** to check placement before enabling the lights. The default sequence begins at 5,300 rpm. Six amber pairs lead into two red pairs at 6,200 and 6,350 rpm. At 6,500 rpm the bar turns solid red.

- **RPM points** adjusts each pair in 50 rpm steps. **Pair spacing** replaces all eight thresholds. Changing the redline shifts the full sequence together.
- **Behavior** controls direction, warning pairs, colors, the final stage and preview speed.
- **Position** sets width, height, alignment and coordinates. **Restore defaults** preserves the enabled state.

Live lights follow engine speed and clear on missing or stale data. Display latency varies. Use the factory tachometer for driving decisions.

## Redline markers · experimental

These static strips have not been verified on the vehicle. They cannot follow a changing cold-engine limit or alter the engine limiter. Keep them disabled if they interfere with factory markings, the needle or warnings.

1. While parked, select **Redline → Strip A** for the longer section. Existing calibrations carry over to A. **Strip B** starts shorter and disabled.
2. Select **Green guide**. Adjust the center, width and thickness in **Position**. Use **Shape** for rotation, curvature and edge softness. A negative curve bows upward. **Endpoints** moves each end before rotation. **Color** sets RGB and opacity.
3. Select **Preview both** to check the gap. **Show factory** temporarily hides both strips. Switching strips moves the guide to the selected strip.
4. Enable each strip separately. **Reset strip A** or **Reset strip B** restores and disables only the selected strip. Shift light thresholds are independent.

## Save and reproduce a layout

**Coordinates** lists positions on the 1920 × 720 panel. X measures from the left to the chosen alignment anchor. Y measures from the top to the vertical center. Changes save automatically. **Reset to defaults** restores readout placement, size and alignment after confirmation. It preserves enabled states, labels and redline calibration.

On your Mac, run `npm run cluster` from the repository root and open [Layout Studio](http://127.0.0.1:7318/). Align a straight-on photo, drag a readout and use the arrow keys for single-pixel adjustments. Hold Shift for 10 pixels. **Car coordinates** copies readout positions into the simulator by manual entry. For the two strips, match **Redline A** and **Redline B** individually. The browser and vehicle save settings separately.

<details>
<summary>Signal details and compatibility</summary>

Boost uses BMW Sport Displays. After three seconds without valid data above 400 rpm, the fallback subtracts atmospheric pressure from DME absolute pressure. Stale values disappear.

The bank 1 flap reader interprets 5–20% as open and 80–95% as closed. Other or stale values hide the icon. It reads 64FD, with a 651E fallback whose scaling still needs vehicle verification. The next read starts about 250 ms after a valid response. While parked, the optional 4A65 condition bit appears after the duty cycle in Diagnostics. It does not control the icon. Cluster Plus sends no flap commands.

</details>

[Credits and signal references](NOTICE) · [Kit license](../../LICENSE) · [Panel limitations](https://github.com/Hyperionism/idrive7-cockpit-plus/blob/main/README_EN.md) · [Renderer reference](https://github.com/Hyperionism/idrive7-cockpit-plus/blob/main/vendor/cauliflowermossgrape-idrive7-apps/apps/redline/cluster_render_client.js)
