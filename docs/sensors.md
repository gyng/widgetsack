# Where readings come from

Most readings need nothing: Widgetsack asks Windows or macOS for them, and only while a widget shows them.
**Sensors** in Studio lists them all with their current values.

## GPU

- **NVIDIA:** load, memory, temperature, power, clock and fan.
- **AMD and Intel on Windows:** load, memory and, if the driver reports it, temperature. These are the numbers Task
  Manager shows. A GPU without memory of its own shows how much it uses of the computer's.
- **Apple silicon:** load and memory.

A reading that your GPU does not report is left out.

## CPU temperature

Windows cannot read it without a driver, so Widgetsack takes it from
[LibreHardwareMonitor](https://github.com/LibreHardwareMonitor/LibreHardwareMonitor), which is free:

1. Start LibreHardwareMonitor as administrator.
2. Select **Options → Remote Web Server → Run**. Keep port 8085.
3. In Studio, add a **Gauge**, **Text** or **Readings** widget and choose **CPU temperature**. It can take a minute to
   appear.

Widgetsack only asks on this computer (127.0.0.1). Turn on **Run On Windows Startup** in LibreHardwareMonitor to keep
the reading after a restart.

## Bluetooth batteries

**Bluetooth Batteries** shows the headphones, mice, keyboards and controllers that tell Windows or macOS their battery
level. Some never do. A device that is not connected shows the level it had last, dimmed.

**Emptiest Bluetooth battery** is the lowest level among the connected devices. Use it in **Status / Alerts** to be told
when one runs low.

## Sound

**BPM and Key**, **Note and Pitch**, **Level Meter** and **Spectrum** listen to what the computer plays, not to the
microphone, and only while they are on screen. The volume you listen at makes no difference to the first two.

- **Tempo and key** are estimates. They need some seconds of music, and a clear beat gives the best tempo. It can be half
  or double what you would tap.
- **Note and pitch** follow one voice or instrument. A chord shows its strongest note.

**Music tempo**, **Music key**, **Note playing**, **Pitch playing** and **Loudness** are also under **Sensors**,
for your own readings and conditions.

On a Mac, macOS asks once whether Widgetsack may record the system's audio. Until you allow it, these widgets show
silence. Change it later in **System Settings → Privacy & Security → Screen & System Audio Recording**.
