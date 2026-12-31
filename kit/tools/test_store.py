"""Exercise the Store's selective source download and build with a dummy SDK."""
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tarfile
import tempfile

root = Path(__file__).resolve().parents[2]
repo = json.loads((root / 'mgu-repo.json').read_text())
assert repo['schema'] == 1
apps = repo['apps']
build = apps['build']
folders = [folder for folder in root.glob(apps['path']) if folder.is_dir()]
assert folders, 'No Store apps found'
for folder in folders:
    spec = json.loads((folder / apps['manifest']).read_text())
    name = spec['id']
    assert name == folder.name and name.startswith('jinetix_'), name
    assert spec['mguHmi'] == apps['mguHmi'] == ['ID7']
    assert (folder / apps['icon']).is_file()
    fields = dict(id=name, version=spec['version'], dir=str(folder.relative_to(root)))
    with tempfile.TemporaryDirectory() as tmp:
        work = Path(tmp)
        for rel in [fields['dir'], *build['shared']]:
            src, dst = root / rel, work / rel
            dst.parent.mkdir(parents=True, exist_ok=True)
            if src.is_dir():
                shutil.copytree(src, dst)
            else:
                shutil.copyfile(src, dst)
        sdk = work / build['sdk']
        sdk.mkdir()
        (sdk / 'index.js').write_text('throw Error("Test stub only");')
        (sdk / 'package.json').write_text('{"name":"oap-sdk","version":"0.0.0"}')
        args = [arg.format(**fields) for arg in build['args']]
        subprocess.run([sys.executable, build['python'], *args], cwd=work, check=True)
        with tarfile.open(work / build['output'].format(**fields)) as archive:
            pkg = json.load(archive.extractfile('package/package.json'))
            assert (pkg['name'], pkg['version']) == (name, spec['version'])
            archive.getmember('package/' + pkg['main'])
            archive.getmember('package/rhmiData/uiDescriptions/ID7/application.xml')
            icon = archive.extractfile(f'package/rhmiData/variantGroups/Common/images/{name}_icon.png')
            assert icon.read() == (folder / apps['icon']).read_bytes(), name
            for notice in ('LICENSE', 'NOTICE', 'kit/LICENSE', 'kit/NOTICE.zh-CN.md'):
                archive.getmember('package/javascript/' + notice)
    print(name, 'Store packaging check passed')
