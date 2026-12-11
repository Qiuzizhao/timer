#!/usr/bin/env python3
"""Select and verify the actual Hermes Release binary, ignoring stale Pod markers."""
import argparse
import json
from pathlib import Path
import re
import shutil
import subprocess
import tarfile
import tempfile
import zipfile


def binary_ids(path):
    result = subprocess.run(["dwarfdump", "--uuid", str(path)], check=True, capture_output=True, text=True)
    ids = dict((arch, uuid.upper()) for uuid, arch in re.findall(r"UUID: ([0-9A-Fa-f-]+) \(([^)]+)\)", result.stdout))
    if not ids:
        raise RuntimeError(f"No Mach-O UUID found: {path}")
    return ids


def assert_release(expected, actual):
    if actual != expected:
        raise RuntimeError(f"Hermes is not the expected Release engine: expected {expected}, found {actual}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--prepare", action="store_true")
    parser.add_argument("--verify", type=Path)
    args = parser.parse_args()
    if not args.prepare and not args.verify:
        parser.error("Specify --prepare or --verify")
    root = Path(__file__).resolve().parent.parent
    pods = root / "ios/Pods"
    version = json.loads((root / "node_modules/react-native/package.json").read_text())["version"]
    artifact = pods / f"hermes-engine-artifacts/hermes-ios-{version}-release.tar.gz"
    if not artifact.is_file():
        raise RuntimeError(f"Missing official Hermes Release artifact: {artifact}")
    binary = Path("destroot/Library/Frameworks/universal/hermes.xcframework/ios-arm64/hermes.framework/hermes")
    with tempfile.TemporaryDirectory(dir=pods, prefix="hermes-release-check-") as temporary:
        stage = Path(temporary)
        with tarfile.open(artifact) as archive:
            member = next(item for item in archive.getmembers() if item.name.lstrip("./") == str(binary))
            expected_file = stage / "expected-hermes"
            expected_file.write_bytes(archive.extractfile(member).read())
        expected = binary_ids(expected_file)
        if args.prepare:
            engine = pods / "hermes-engine"
            current = engine / binary
            if not current.is_file() or binary_ids(current) != expected:
                prepared = stage / "hermes-engine"
                prepared.mkdir()
                subprocess.run(["tar", "-xf", str(artifact), "-C", str(prepared)], check=True)
                assert_release(expected, binary_ids(prepared / binary))
                if engine.exists():
                    shutil.rmtree(engine)
                prepared.rename(engine)
                print("Replaced inconsistent Hermes cache with the official Release engine")
            # A pod install may reset the engine without resetting this marker.
            (pods / ".last_build_configuration").write_text("Release")
            assert_release(expected, binary_ids(current))
            print("Hermes Release engine prepared:", expected)
        if args.verify:
            target = args.verify.resolve()
            if target.suffix == ".ipa":
                with zipfile.ZipFile(target) as archive:
                    names = [name for name in archive.namelist() if re.fullmatch(r"Payload/[^/]+\.app/Frameworks/hermes\.framework/hermes", name)]
                    if len(names) != 1:
                        raise RuntimeError("Expected exactly one Hermes binary in the IPA")
                    actual_file = stage / "actual-hermes"
                    actual_file.write_bytes(archive.read(names[0]))
            else:
                actual_file = target / "Frameworks/hermes.framework/hermes"
            assert_release(expected, binary_ids(actual_file))
            print("Packaged Hermes Release engine verified:", expected)


if __name__ == "__main__":
    main()
