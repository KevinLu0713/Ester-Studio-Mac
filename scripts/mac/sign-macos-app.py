#!/usr/bin/env python3
import ctypes
import os
import subprocess
import sys

lib = ctypes.CDLL('/usr/lib/libSystem.B.dylib')
lib.listxattr.argtypes = [ctypes.c_char_p, ctypes.c_void_p, ctypes.c_size_t, ctypes.c_int]
lib.listxattr.restype = ctypes.c_ssize_t
lib.removexattr.argtypes = [ctypes.c_char_p, ctypes.c_char_p, ctypes.c_int]
lib.removexattr.restype = ctypes.c_int
XATTR_NOFOLLOW = 1
MACHO_MAGICS = {
    'cffaedfe', 'feedfacf', 'cefaedfe', 'feedface',
    'cafebabe', 'cafebabf', 'bebafeca',
}


def run(args):
    result = subprocess.run(args, capture_output=True, text=True)
    if result.returncode != 0:
        sys.stderr.write(result.stdout + '\n' + result.stderr + '\n')
        raise SystemExit(f'Command failed ({result.returncode}): {args[:4]}')


def remove_detritus_xattrs(app):
    paths = [app]
    for dirpath, dirnames, filenames in os.walk(app, followlinks=False):
        for name in dirnames + filenames:
            paths.append(os.path.join(dirpath, name))
    for p in paths:
        if os.path.islink(p):
            if not os.path.exists(p) and '/node_modules/.bin/' in p:
                try:
                    os.unlink(p)
                except OSError:
                    pass
            continue
        b = os.fsencode(p)
        buf = ctypes.create_string_buffer(2048)
        n = lib.listxattr(b, buf, 2048, XATTR_NOFOLLOW)
        if n <= 0:
            continue
        for x in buf.raw[:n].split(b'\x00'):
            if x in (b'com.apple.FinderInfo', b'com.apple.ResourceFork', b'com.apple.quarantine'):
                lib.removexattr(b, x, XATTR_NOFOLLOW)


def main():
    app, entitlements = os.path.abspath(sys.argv[1]), os.path.abspath(sys.argv[2])
    contents = os.path.join(app, 'Contents')
    resources = os.path.join(contents, 'Resources')
    frameworks = os.path.join(contents, 'Frameworks')
    python_root = os.path.join(resources, 'chemistry-python')

    mach_o_files = []
    for dirpath, _, filenames in os.walk(python_root):
        for name in filenames:
            p = os.path.join(dirpath, name)
            if os.path.islink(p):
                continue
            with open(p, 'rb') as f:
                magic = f.read(4).hex()
            if magic in MACHO_MAGICS:
                mach_o_files.append(p)
    for i in range(0, len(mach_o_files), 40):
        run(['codesign', '--force', '--sign', '-', *mach_o_files[i:i + 40]])

    loose_dylibs = []
    for dirpath, _, filenames in os.walk(app):
        for name in filenames:
            p = os.path.join(dirpath, name)
            if os.path.islink(p) or not name.endswith('.dylib') or python_root in p:
                continue
            loose_dylibs.append(p)
    for i in range(0, len(loose_dylibs), 40):
        run(['codesign', '--force', '--sign', '-', *loose_dylibs[i:i + 40]])

    frameworks_list = [os.path.join(frameworks, d) for d in os.listdir(frameworks) if d.endswith('.framework')]
    frameworks_list.sort(key=lambda p: -p.count(os.sep))
    for fw in frameworks_list:
        run(['codesign', '--force', '--sign', '-', fw])

    helpers = sorted(os.path.join(frameworks, d) for d in os.listdir(frameworks) if d.endswith('.app'))
    for helper in helpers:
        run(['codesign', '--force', '--sign', '-', '--entitlements', entitlements, helper])

    remove_detritus_xattrs(app)
    run(['codesign', '--force', '--sign', '-', '--entitlements', entitlements, app])
    run(['codesign', '--verify', '--deep', '--strict', app])
    print(f'Signed and verified: {app} ({len(mach_o_files)} Python Mach-O files)')


if __name__ == '__main__':
    main()
