import json
import shutil
import sys
from pathlib import Path


source, destination = map(Path, sys.argv[1:])
destination.mkdir(exist_ok=True)
for test in json.loads((source / "manifest.json").read_text()):
    for item in test.get("attachments", []):
        for theme in ("Light", "Dark"):
            if f"iOS 27 Home {theme}" in item.get("suggestedHumanReadableName", ""):
                shutil.copyfile(source / item["exportedFileName"], destination / f"home-{theme.lower()}.png")
        for phase in ("somaLanding", "somaEmail", "somaInvite", "somaDevice"):
            if f"iOS 27 {phase}" in item.get("suggestedHumanReadableName", ""):
                shutil.copyfile(source / item["exportedFileName"], destination / f"{phase}.png")
