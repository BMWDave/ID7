"""Build with the SDK from a trusted compatible personal iDrive 7 package."""
import argparse
import json
from pathlib import Path
import tarfile
import tempfile

import build


def build_eca(package):
    with tempfile.TemporaryDirectory() as directory:
        with tarfile.open(package, 'r:gz') as archive:
            for name in ('index.js', 'package.json'):
                key = 'source/node_modules/oap-sdk/' + name
                matches = [m for m in archive if m.name in (key, './' + key)]
                if len(matches) != 1 or not matches[0].isfile() or not 0 < matches[0].size <= 32000000:
                    raise ValueError('Expected one SDK file at ' + key)
                Path(directory, name).write_bytes(archive.extractfile(matches[0]).read())
        json.loads(Path(directory, 'package.json').read_text(encoding='utf8'))
        build.SDK = directory
        build.build('jinetix_flex_fuel')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('package', help='Path to your compatible .mgu file')
    build_eca(parser.parse_args().package)
