<!-- SPDX-License-Identifier: MIT -->
# Flex Fuel

**Auto** checks the MHD marker and 5D55 profile first. A recognized MHD tune stays on the MHD reader even when its profile is unsupported or CAN data is missing. Without an MHD marker, Auto checks the bootmod3 build and uses a matching calibrated channel. Without either marker, it checks standard sources. See [MHD compatibility](#mhd-compatibility) for profile limitations.

Use **Settings → Read E% from** to override Auto. A forced reader still validates its own marker and profile. **Source → Check again** retries the selected mode. The default target is E40. Existing settings take precedence.

## Compatibility

Flex Fuel requires a rooted iDrive 7 head unit with `idrive7-renderd` 2.1.18 and `mgu-inputgate` 1.1.0 from the [upstream kit](https://github.com/cauliflowermossgrape/idrive7-apps).

### MHD compatibility

The MHD reader checks the marker and DME program family. Only 5D55 proceeds to clear and define a temporary diagnostic identifier (F303 or F301). Alex Perea captured the profile on `00005D55503C05`. Addresses on other revisions remain unverified.

On **Source**, CAN is the sensor reading used for the gauge and calculator. Active is the tune's value. The sensor can read E40 while Active shows E0. Compare with the MHD app in a separate session. Close other diagnostic loggers while using Flex Fuel, and close Flex Fuel before flashing.

![Simulated MHD Source screen](../../docs/Source.png)

### bootmod3 compatibility

A detected build needs a calibrated ethanol channel. Open **Source → Calibrate Reading** while parked. Use **Recalibrate** to replace an existing channel. If no reader works, select **Set manually** and enter a reading from an independent gauge.

## App pages

- **Ethanol:** E% big, on a 0-100 bar (E10, E30, E50, E85 marked), against your target, the fuel in
  the tank and the last 24 hours.
- **Refuel:** how much E85 and how much pump fuel (93 octane, ...) to put in to reach your target
  blend with a full tank. It works from the E% measured now, the fuel in the tank (from the car, or
  set with +/- when the car doesn't send it) and your tank size, and accounts for the ethanol in your
  station's E85 (often 70-85 %) and in the pump fuel (E10). Also what E85 only or pump fuel only would
  give. **US gallons by default**. Choose litres, US gallons or UK (Imperial) gallons under *Volume unit*. Gallon presets also show litres. The calculator keeps volumes in litres between unit changes, including the selected fill amount.
- **Tank size: Auto or set manually** (setting *Fuel tank size*). The car doesn't report its tank's
  size, so *Auto* learns it from the fuel level the car reports: after a fill-up (the level held 20 s,
  8 l or more above the level before), the tank holds at least that much. Fill up to full once with
  the ignition on and the app running (open it after filling up). A partial fill-up gives a size too
  small at first, and the next fuller one raises it; it never goes down. Until then, and in *Set by
  hand*, the size set in Settings is used. The 23 manual presets range from 25 L to 24 US gal (90.8 L), including 22 US gal. A 65 L tank is
  17.2 US gal or 14.3 UK gal. Upgrades retain the previously active tank capacity and fill amount.
  On the native fixed menu, a value between presets highlights the nearest option until you select a new one. *Reset Capacity* on the Refuel
  page starts again.

- **Fill up:** a full tank (the default), **to an amount** in the tank (for example to 10 gal), or **adding an
  amount** (for example 8 gal). The button on the Refuel page's right panel switches between them, − and +
  set the amount; the same choices are in Settings (*Fill up*, *Fill amount*, in the volume unit). The planner
  then works out the E85 and pump fuel for that amount, whatever the tank's size.
- **History:** E% over the last 1 to 365 days (setting), lowest and highest.
- **Source** shows the selected reader, connection status and diagnostic replies.
  With a recognized bootmod3 build, this page also offers reading calibration.
- **Readiness** shows READY, CAUTION, WAIT or NO DATA and explains the highest-priority issue.
- **Pulls (Automatic Pull Monitoring):** a verdict after every full-throttle pull, **OK**, **WATCH** or **STOP**, with the
  reasons, tagged with the E% of the fuel in the tank. See below.
- **Stations** estimates ethanol content from before-and-after readings and compares ignition timing across recorded pulls.

**Automatic Pull Monitoring.** With the Flex Fuel screen open, a pull starts when the engine makes full-load torque above
2000 rpm and ends when it lets off. Both come from the car's own engine torque and engine speed broadcasts
(FES `statusActualValueTorque2`, as Redline and Warm-Up read it); nothing is asked for that. The pedal broadcast
isn't used: its scaling is unknown (Live Data's guess reads 60-96 % at a light touch, which made recording start
and stop "pulls" at part throttle). The app learns the car's full-load torque at each engine speed (500 rpm
bands) from the torque it sends. A pull starts at 85 % of that (and at least 250 Nm), held 0.25 s; it ends when
torque stays under 60 % of the pull's own highest, or the revs under 1500, for 0.8 s, long enough to ride
through a shift's torque cut. As a pull starts, Flex Fuel drops its own queued E% reads, so the pull's first
readings aren't held up. During the pull the app reads the DME over the same read-only link, in turn, as fast
as it answers: boost and its target, lambda and its target, rail pressure and its target, knock retard, the
ignition angle of each cylinder, low pressure fuel, intake and charge air temperature. Pulls shorter than
1.5 s are dropped; only readings above 2500 rpm count. A single bad reading doesn't trip a check: each one
uses the 2nd or 3rd worst value.

| Check | WATCH from | STOP from |
|---|---|---|
| knock retard | 3° | 6° |
| one cylinder's timing below the others' median | 2.5° | 4.5° |
| lambda above (leaner than) its target | 0.04 | 0.07 |
| rail pressure under its target | 10 % | 20 % |
| low pressure fuel drop from the pull's start | 30 % | 45 % |
| boost over its target | 150 hPa | 250 hPa |
| intake air | 60 °C | 70 °C |

The page shows the last verdict big. The boost and lambda charts against target, and the earlier pulls,
show only when the car stands (the verdict alone while driving). There is no OK without knock retard,
lambda and rail pressure: when the engine unit doesn't send one of them, the pull shows NO VERDICT and which. The last 50 pulls are kept on the head
unit. Nothing is read while the screen is hidden, in Stop all or in the demo; setting *Automatic Pull Monitoring* turns
it off. The identifiers and scalings are the DME8FF ones Live Data uses (`4205`, `4AB0`, `5889`, `5816`,
`58EF`, `5837`, `554C`, `4A49`-`4A4F`, `58F3`, `580F`, `59D4`); they and the limits are **not checked on
a car yet**, and a tune can change what's normal. This is a warning light, not a datalog.

**Readiness** is advisory. WAIT takes priority when a check fails. Without a failure, missing oil temperature gives NO DATA. Other missing checks or warnings give CAUTION. READY means all checks passed.

| Check | Condition |
|---|---|
| Oil temperature | At least 90 °C for five minutes |
| Coolant temperature | At least 80 °C |
| Fuel blend | A stable ethanol reading |
| Intake air | CAUTION at 15 °C above ambient, WAIT at 25 °C above ambient or 60 °C absolute |
| Previous pull | STOP gives WAIT and WATCH gives CAUTION for 24 hours |
| Tire pressure | CAUTION below 95% of target, WAIT below 90% |
| Ethanol target | CAUTION more than five percentage points from target |

Each recorded pull includes its initial readiness checks. After five pulls,
*Historical Analysis* lists, for each check, how often pulls made while it failed went WATCH or STOP, against
the others: which checks matter on this car. While driving only the word and its reason show; the checks
and the lessons when the car stops. The intake air is one more short read of the DME with each E% reading,
while the screen shows (disabling Automatic Pull Monitoring also disables this reading); the tyre pressures are read only then.

**Station Truth.** E85 at the pump can be anything from about E51 to E83, and the label rarely says. The car
can measure it: at a fill-up (the tank learner sees the fuel level rise 8 l or more) the tank held F litres
at E% b (the last reading before the fill) and holds T litres after it; once the new fuel reaches the sensor
it reads a. The fuel added then had

    (a × T − b × F) ÷ (T − F)   % ethanol

with a range from the fuel gauge (±2 l each side) and the sensor (±2 %). How to get one:

1. Open Flex Fuel before you fill up (or any time since the last fill-up): that is the reading before.
2. Fill up with one fuel, 15 l or more (smaller top-ups give a range too wide to say anything).
3. The station: where the car stood at the fill-up, from the car's own GPS (the navigation's
   positioning service). At a place you filled up before, the station is picked by itself. At a new
   place, pick the brand once on the Stations page (and what went in: E85, pump fuel or both); a second
   place of the same brand gets the next number (Shell 2). Without a GPS fix (an underground garage, or a
   car without the service) pick the station by hand; the last one picked is offered first.
4. Drive with Flex Fuel open: after 4 minutes of driving (the fuel line still holds the old fuel) and
   readings that agree within 1.5 % for 90 s, the result shows, e.g. **E64 ± 4 %, the E85 you added**.

*Your stations* lists each one with its fills averaged (weighted by how sure each was), the range seen,
and **timing**: recorded pulls on that station's fuel (between that fill-up and the next) against your
other pulls at a similar E% (within 8 %), as the DME's mean ignition angle above 2500 rpm, with the mean
knock retard. *Use* sets *Ethanol in the station's E85* (Refuel page) to what that station really sold.
The list also says how far each station is from where the car is now (*here* within 150 m). A mixed fill
(E85 and pump fuel together) is kept but not measured: the two can't be told apart.

**GPS.** The fix comes from `de.bmw.infotainment.navigation.positioning.Positioning` (instance
`Main_Instance`): `currentLocation` (the navigation's map-matched position, WGS-84 degrees), and
`rawPositionData` (the receiver's own fix) when that is missing, invalid or more than 2 s old. The
interface and field names are the ones [bmw-hud-nav](https://github.com/bigfu-99/bmw-hud-nav) (MIT)
reads; their values' layout isn't documented, so the coordinates are looked for in any of the ways a
struct can nest them, and a fix marked invalid, no fix or 0,0 is dropped. It is declared optional: a car
whose firmware doesn't have it still installs the app, and the station is then picked by hand. Read every
5 s; a fill-up takes the last fix of the 10 minutes before it. **Not checked on a car yet**: the log says
`GPS: fix received` once one arrives, or `GPS not available: ...`. The positions stay on the head unit, in
`stations.json` with the fill-ups, rounded to about 10 cm; nothing is sent anywhere.
The fuel level is read only while Flex Fuel is on the screen: open it at the pump after filling, before you drive
off, or the fill-up gets the place where you opened it (none while driving).
The last 200 fill-ups are kept (`stations.json`). The fuel gauge and the sensor's lag are the weak points:
one fill-up says roughly, a few say well.

**Standard sources.** In generic mode the app checks these DME responses.

| Source | Request | Reply |
|---|---|---|
| BMW identifier `550D` ("Prozent Alkohol im Kraftstoff") | `22 55 0D` | `62 55 0D xx`: xx × 100 / 255 % |
| OBD-II PID `52` (ethanol fuel %) | `01 52` | `41 52 xx`: xx × 100 / 255 % |

Auto ignores generic zero placeholders. If two positive readings differ by more than one percentage point, the app withholds the reading. Verify against your gauge before choosing a specific source. When there is no reliable reading, the calculator waits for one or for explicit manual input.

**On a bootmod3 car both answered 0 %** while the flex gauge showed E9-10. The app decodes `550D`
exactly as BMW defines it (one byte, × 100/255), so the DME itself says 0: the tune keeps the sensor's
reading in its own memory, which BM3's app logs (see *Finding E% in bootmod3's memory*).

**Tried and ruled out: the rev counter.** bootmod3 shows E% on the tachometer while the cruise control
button is held. Version 0.6 read the engine speed the car sends to the head unit at that moment, and found
it stays the real engine speed. bootmod3 moves only the needle the instrument cluster draws, and no other
engine-speed value reaches the head unit. So it can't be read that way.

**The bootmod3 memory reference** ([StepwiseCord804/Idrive_7_new_apps `docs/bm3-memory`](https://github.com/StepwiseCord804/Idrive_7_new_apps/tree/main/docs/bm3-memory)):
what bootmod3's CustomROM keeps where in the DME's memory, per build: the marker, the control block, the map
and burble fields (from `apps/live_adjustments/bm3_profiles.js`) and the ethanol candidates found with this
app, each marked confirmed, likely or candidate, with evidence (MIT). `bm3_blocks.js` here holds the same
control-block table.

**Finding E% in bootmod3's memory.** bootmod3 keeps E% in its own memory, at an address it doesn't publish.
Apps that switch bootmod3 maps (Live Adjustments, from *BM3 Live* by ezl0l) know where its **control block**
is for each bootmod3 build. They read bootmod3's marker (`0x807FFE50`) to learn the build, and the map
switch sits at the block's start + 6 (`apps/jinetix_flex_fuel/bm3_blocks.js`, the bases of `apps/live_adjustments/bm3_profiles.js`). Flex
Fuel looks for E% in that block, **only reading**:

1. While parked, open **Source → Calibrate Reading**. Auto and the explicit bootmod3 setting both support this flow. Calibration matches a DME channel to an independent gauge. It does not modify the sensor or tune.
2. Use **−** and **+** to match the current gauge reading, then choose **Scan**. Keep the screen open to see which readings follow your gauge.
3. The app can identify a single moving match automatically. If you can independently verify a candidate, select **Select** and confirm. Otherwise, scan again after a fill-up once the blend has settled. A change of at least three percentage points helps distinguish candidates.
4. **Back to Source** leaves the active channel unchanged. **Reset Scan** clears the pending matches. A confirmed match replaces the saved channel and returns you to Source. **Recalibrate** repeats this process without changing your source preference.

The read-only link allows only bootmod3's marker and the known control blocks
(`kit/readonly-diag.js` `opts.memory`): no other memory, no writes, no sessions. It can fail: the DME may
refuse memory reads from the head unit, your bootmod3 build may not be in the table, or E% may not be kept
in that block. The Source page says which.

**Or set the address yourself.** If bootmod3 gives you the address of its *Flex Ethanol %* channel, set it
in `apps/jinetix_flex_fuel/bm3_ram.js` (`address: '0x…'`, `type: null`) and rebuild the app. The Source page
then shows every way its bytes could be a percentage; set `type` to the one that matches your gauge. Select **bootmod3** to use a manually configured channel.

`copy` is a second address that holds the same value. Both are then read each time. If they differ by more than
3 %, or one holds no percentage, the app withholds the reading. Choose **Source → Recalibrate** to check for a moved channel. No address is
shipped, since it belongs to one bootmod3 build. On the 2022 G20 (R4C9L8S02) it is `0x60038096` with the copy at
`0x60038140`, both `u8`.

**Not possible: the sensor's own CAN frame.** The kit's ethanol analyser sends E% on CAN (ID `0x0EC`, or
`0x0ED`, byte 0 = %) to the DME. The head unit isn't on that bus: it gets only the signals BMW's gateway
passes on, and apps have no raw CAN access.

If you have an independent gauge, select **Set manually** and enter its reading. Update it after each fill-up once the fuel has mixed. Manual mode uses that value for the planner and history.

**Standard and BM3 modes.** Requests go through the kit's `readonly-diag.js`, which refuses anything
but reading requests before they leave the head unit: no writes, no sessions, and memory reads (UDS `23`)
only inside bootmod3's marker and its known control blocks, at most 64 bytes at a time. It asks only
while its screen is shown, every 5 s by default, and stops at once on *Stop all*.
**Close the app while flashing the DME.** History is kept in the app's data folder only while the
app is open.

**Experimental:** finding E% in bootmod3's memory has been tried on one car (2022 G20, MG1CS201, bootmod3
build R4C9L8S02): the DME answered the memory reads, the build's block was found, and E% is at the block +
`0x096` (`0x60038096`, 1 byte, whole %); the owner reports it held through fill-ups. Other builds are untested. The standard sources (`550D`, PID 52), *Set manually* and the
fill-up planner don't depend on it.

**Licence:** MIT (`LICENSE`, Copyright (c) 2026 StepwiseCord804). Also maintained in
[StepwiseCord804/Idrive_7_new_apps](https://github.com/StepwiseCord804/Idrive_7_new_apps) (`apps/swc_flex`).
