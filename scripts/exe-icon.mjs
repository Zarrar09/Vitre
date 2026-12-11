// Replaces the icon of a Windows program with the images of an .ico file.
//
// Vitre's installer is Mozilla's prebuilt 7-Zip stub with the setup program appended, and
// the stub carries Firefox's installer icon. The installer step copies the stub and swaps
// that icon for Vitre's before the setup program is added. The .ico parsing is plain
// JavaScript; the write uses Windows' own UpdateResource API, so it only runs on Windows,
// which is the only place the installer is made.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';

// Splits an .ico file into the resources a program stores: one RT_ICON per image, numbered
// from 1, and the RT_GROUP_ICON directory that lists them.
export function iconResources(ico) {
  if (ico.length < 6 || ico.readUInt16LE(0) !== 0 || ico.readUInt16LE(2) !== 1) throw new Error('Not an .ico file');
  const count = ico.readUInt16LE(4);
  if (count === 0 || ico.length < 6 + 16 * count) throw new Error('The .ico file has no images');
  const group = Buffer.alloc(6 + 14 * count);
  group.writeUInt16LE(0, 0);
  group.writeUInt16LE(1, 2);
  group.writeUInt16LE(count, 4);
  const images = [];
  for (let i = 0; i < count; i++) {
    const entry = 6 + 16 * i;
    const size = ico.readUInt32LE(entry + 8);
    const offset = ico.readUInt32LE(entry + 12);
    if (offset + size > ico.length) throw new Error(`Image ${i + 1} of the .ico file is cut off`);
    images.push({ id: i + 1, data: ico.subarray(offset, offset + size) });
    // The group entry is the file entry with the 4 byte offset replaced by a 2 byte id.
    ico.copy(group, 6 + 14 * i, entry, entry + 12);
    group.writeUInt16LE(i + 1, 6 + 14 * i + 12);
  }
  return { images, group };
}

// Removes every icon and icon group from the program, then adds the new ones as group 1, in
// the language the old icons used. Group 1 is the one Explorer shows.
const UPDATE = String.raw`
param([string]$Spec)
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System; using System.Collections.Generic; using System.Runtime.InteropServices;
public static class VitreIcon {
  [DllImport("kernel32", SetLastError=true, CharSet=CharSet.Unicode)] static extern IntPtr LoadLibraryEx(string f, IntPtr h, uint flags);
  [DllImport("kernel32")] static extern bool FreeLibrary(IntPtr h);
  delegate bool NameProc(IntPtr m, IntPtr type, IntPtr name, IntPtr p);
  delegate bool LangProc(IntPtr m, IntPtr type, IntPtr name, ushort lang, IntPtr p);
  [DllImport("kernel32")] static extern bool EnumResourceNames(IntPtr m, IntPtr type, NameProc cb, IntPtr p);
  [DllImport("kernel32")] static extern bool EnumResourceLanguages(IntPtr m, IntPtr type, IntPtr name, LangProc cb, IntPtr p);
  [DllImport("kernel32", SetLastError=true, CharSet=CharSet.Unicode)] static extern IntPtr BeginUpdateResource(string f, bool deleteAll);
  [DllImport("kernel32", SetLastError=true)] static extern bool UpdateResource(IntPtr u, IntPtr type, IntPtr name, ushort lang, byte[] data, uint size);
  [DllImport("kernel32", SetLastError=true)] static extern bool EndUpdateResource(IntPtr u, bool discard);
  public static void Set(string file, byte[][] images, byte[] group) {
    var old = new List<int[]>();
    var m = LoadLibraryEx(file, IntPtr.Zero, 0x22);
    if (m == IntPtr.Zero) throw new Exception("Cannot open " + file + ": error " + Marshal.GetLastWin32Error());
    foreach (int type in new[] { 3, 14 }) {
      EnumResourceNames(m, (IntPtr)type, (m1, t, n, p) => {
        if (((long)n >> 16) != 0) throw new Exception("Named icon resources are not supported");
        EnumResourceLanguages(m1, t, n, (m2, t2, n2, lang, p2) => { old.Add(new[] { type, (int)n2, lang }); return true; }, IntPtr.Zero);
        return true;
      }, IntPtr.Zero);
    }
    FreeLibrary(m);
    ushort language = old.Count > 0 ? (ushort)old[0][2] : (ushort)1033;
    var u = BeginUpdateResource(file, false);
    if (u == IntPtr.Zero) throw new Exception("Cannot update " + file + ": error " + Marshal.GetLastWin32Error());
    bool ok = true;
    foreach (var r in old) ok &= UpdateResource(u, (IntPtr)r[0], (IntPtr)r[1], (ushort)r[2], null, 0);
    for (int i = 0; i < images.Length; i++) ok &= UpdateResource(u, (IntPtr)3, (IntPtr)(i + 1), language, images[i], (uint)images[i].Length);
    ok &= UpdateResource(u, (IntPtr)14, (IntPtr)1, language, group, (uint)group.Length);
    if (!ok) { EndUpdateResource(u, true); throw new Exception("UpdateResource failed: error " + Marshal.GetLastWin32Error()); }
    if (!EndUpdateResource(u, false)) throw new Exception("EndUpdateResource failed: error " + Marshal.GetLastWin32Error());
  }
}
'@
$s = Get-Content -Raw $Spec | ConvertFrom-Json
[byte[][]]$images = @($s.images | ForEach-Object { ,[Convert]::FromBase64String($_) })
[VitreIcon]::Set($s.file, $images, [Convert]::FromBase64String($s.group))
`;

export function setExeIcon(exe, icoPath) {
  if (process.platform !== 'win32') throw new Error('Changing a program icon needs Windows');
  const { images, group } = iconResources(readFileSync(icoPath));
  const dir = mkdtempSync(join(tmpdir(), 'vitre-icon-'));
  try {
    const spec = join(dir, 'spec.json');
    const script = join(dir, 'set-icon.ps1');
    writeFileSync(spec, JSON.stringify({ file: exe, images: images.map(i => i.data.toString('base64')), group: group.toString('base64') }));
    writeFileSync(script, UPDATE);
    const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script, '-Spec', spec], { encoding: 'utf8' });
    if (r.status !== 0) throw new Error(`Could not set the icon of ${exe}:\n${r.stderr || r.stdout}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
