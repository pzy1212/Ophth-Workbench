#!/usr/bin/env python3
"""Print a desktop entry using the absolute paths of this checkout."""

from pathlib import Path


def entry_value(value: str) -> str:
    return value.replace("\\", "\\\\").replace("\n", "\\n").replace("\r", "\\r")


def exec_argument(value: str) -> str:
    # Desktop Exec quoting is separate from shell quoting. First escape its
    # reserved characters, then escape backslashes for the entry value parser.
    quoted = "".join("\\" + char if char in '\\"`$' else char for char in value)
    return entry_value('"' + quoted.replace("%", "%%") + '"')


directory = Path(__file__).resolve().parent
launcher = directory / "open-workbench.sh"
icon = directory / "workbench.svg"
if not launcher.is_file() or not icon.is_file():
    raise SystemExit("Missing workbench launcher or icon")

print(f"""[Desktop Entry]
Type=Application
Version=1.0
Name=Ophth Workbench
Name[zh_CN]=眼科工作台
Comment=Open Ophth Workbench
Comment[zh_CN]=打开眼科工作台
Exec={exec_argument(str(launcher))}
Icon={entry_value(str(icon))}
Terminal=false
StartupNotify=false
Categories=Science;MedicalSoftware;
Keywords=Ophth;Workbench;眼科;工作台;
X-GNOME-UsesNotifications=true
""", end="")
