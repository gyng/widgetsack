# Layout of the Mac download, read by dmgbuild (client/scripts/mac-dmg.mjs).
# Positions match dmg.html, which draws what is behind the icons.
import os

app = defines["app"]  # noqa: F821 - dmgbuild provides it

format = "ULFO"
filesystem = "HFS+"
files = [app]
symlinks = {"Applications": "/Applications"}
icon = os.path.join(app, "Contents/Resources/icon.icns")
background = defines["background"]  # noqa: F821
window_rect = ((240, 240), (660, 420 + 32))  # and the title bar
default_view = "icon-view"
show_status_bar = show_tab_view = show_toolbar = show_pathbar = show_sidebar = False
icon_size = 128
text_size = 13
icon_locations = {os.path.basename(app): (180, 196), "Applications": (480, 196)}
