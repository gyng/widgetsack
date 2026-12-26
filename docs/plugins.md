# Plugins

Plugins connect widgets to external services.
Packages can add widget templates, themes, and sensor sources.

## Configure a connection

1. Open **Plugins** in Studio.
2. Select a service to open its settings.
3. Enter the settings.
4. Select **Test** if the service has this action.
5. Select **Save**. For Home Assistant and MQTT, select **Connect**.

The widget catalog shows the connection status and a **Configure** action for Home Assistant and AI Provider.
Select **Configure** when a widget reports that its connection is not configured.

## Calendar feed

Select **Agenda** in Plugins and add the ICS address of a calendar. Add as many as 10; their events show together.
Keep a private calendar address secret. `webcal://` addresses also work.
After you save, Studio shows only the name of each calendar's website. Select **Remove** to take one out.
If a calendar cannot be read for a while, its last events stay.
Add an Agenda widget to show the events, or use **Status / Alerts** for meeting reminders.

Times appear in the computer's local timezone.
The feed can supply its own timezone rules or use IANA timezone names.
Repeating events are expanded for the next 366 days.
Non-repeating future events can appear beyond this period.
The list holds up to 2,048 events. A warning appears when it reaches this limit or some events cannot be read.

## News

Select **RSS** in Plugins and enter the address of a feed, or of several, one on each line. Their headlines take turns.
Select a headline in the widget to open its page.

## Weather in several places

**Weather** in Plugins sets your location. To show another place in one widget, select the widget in Studio, type a name
under **Place** and select **Find**. Weather, Air Quality and Sun & Moon each have this setting, for up to 8 places.

## Install a package

1. Open **Plugins**.
2. Find **Packages**.
3. Enter a package URL or GitHub repository in **Install a package**.
4. Select **Install**.
5. Turn on the package. Review any permissions it requests before you accept.

Accepted sources include `owner/repo`, a GitHub repository URL, and an HTTPS URL ending in `plugin.json`.
A repository URL uses its `main` branch.
Use a GitHub `tree/<ref>` URL to select a branch or tag.

New packages are off.
The enable prompt lists network hosts and widget or theme features that need approval.
Embedded pages in shared widgets stay sandboxed after parameter changes.
Only enable packages from sources you trust.

## Use a package

Templates from an enabled package appear in the catalog, in **Layout → Add** and in **My widgets**.
In **Layout → Add**, select a template to add a copy to your layout.
Package sensors appear in **Sensors** with IDs that start with `pkg.`.

## Update or remove a package

Select **Check for updates** on a package installed from a URL.
Select **Update** if a different version is available.
Updates are checked only when you request them.
If an update adds something that needs your approval, that part stays off, and the package waits in Studio's **Inbox**.
Select **Review** there to see what it can do.

Turn off a package to stop its source and remove its templates and theme from the catalog.
Select **Remove** to delete the installed package.
Packages copied into the configuration folder have no automatic update source.

For package creation and manual installation paths, see [Plugin packages](dev/plugin-packages.md).
