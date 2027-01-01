# BMWDave · iDrive 7 apps

## Flex Fuel

Monitor ethanol content, track changes over time and calculate how much E85 and pump fuel to add for your target blend.

![Flex Fuel showing a simulated E40 sensor reading](docs/Ethanol.png)

### Get started

1. On a rooted BMW iDrive 7 head unit, add `BMWDave/ID7` to [MGU Store](https://github.com/robertnisipeanu/mgu-store) and install **Flex Fuel**.
2. While parked, open **Source** to check the reading. To choose a reader manually, go to **Settings → Read E% from**.

**Experimental.** Vehicle installation and readings remain unverified. Confirm the reading with an independent gauge and check that your tune supports the blend. Close Flex Fuel before flashing the DME.

[Compatibility and app guide](apps/jinetix_flex_fuel/README.md) · [Development and simulator](docs/DEVELOPMENT.md)

## Cluster Plus

Add drive mode, coolant and oil temperatures, boost, MHD ethanol and exhaust flap status to a compatible iDrive 7 instrument cluster. Customize the layout while parked and set shift lights to match your preferred RPM range.

Install **Cluster Plus** from the same MGU Store source. A compatible KOMBI4 cluster and an available cluster renderer panel are required. The optional redline markers are experimental.

[Setup and calibration](apps/jinetix_cluster_plus/README.md) · [Cluster Plus credits](apps/jinetix_cluster_plus/NOTICE)

## Credits

Built on [cauliflowermossgrape’s MGU App Kit](https://github.com/cauliflowermossgrape/idrive7-apps) and StepwiseCord804’s [Flex Fuel](apps/jinetix_flex_fuel/LICENSE), with MHD support from [Alex Perea](apps/jinetix_flex_fuel/NOTICE). [Kit license](LICENSE).

Independent community project. Unaffiliated with BMW or MHD.
