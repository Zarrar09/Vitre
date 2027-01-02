// Sets the screen of a Windows that is nobody's: its size, how large Windows draws on it, and high contrast.
//   screen.exe <width> <height> <percent> [contrast]
// Says what it became, as Windows gives the nearest it can.
using System;
using System.Runtime.InteropServices;

static class Screen {
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct Mode {
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string Name;
        public short Spec, Driver, Size, Extra; public int Fields, X, Y, Turned, Fixed;
        public short Colour, Duplex, YRes, TrueType, Collate;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string Form;
        public short LogPixels; public int Bits, Width, Height, Flags, Hertz, A, B, C, D, E, F, G, H;
    }
    [StructLayout(LayoutKind.Sequential)] struct Head { public int Type, Size, AdapterLow, AdapterHigh, Id; }
    // Not in Windows' documents, but what its own settings page uses: steps away from the recommended one.
    [StructLayout(LayoutKind.Sequential)] struct Steps { public Head Head; public int Least, Now, Most; }
    [StructLayout(LayoutKind.Sequential)] struct Step { public Head Head; public int To; }
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct Contrast { public int Size, Flags; public string Scheme; }

    [DllImport("user32", CharSet = CharSet.Unicode)] static extern bool EnumDisplaySettingsW(string device, int which, ref Mode mode);
    [DllImport("user32", CharSet = CharSet.Unicode)] static extern int ChangeDisplaySettingsW(ref Mode mode, int how);
    [DllImport("user32")] static extern int GetDisplayConfigBufferSizes(int which, out int paths, out int modes);
    [DllImport("user32")] static extern int QueryDisplayConfig(int which, ref int paths, byte[] path, ref int modes, byte[] mode, IntPtr none);
    [DllImport("user32")] static extern int DisplayConfigGetDeviceInfo(ref Steps steps);
    [DllImport("user32")] static extern int DisplayConfigSetDeviceInfo(ref Step step);
    [DllImport("user32", CharSet = CharSet.Unicode)] static extern bool SystemParametersInfoW(int what, int size, ref Contrast with, int how);

    static readonly int[] Percents = { 100, 125, 150, 175, 200, 225, 250, 300, 350, 400, 450, 500 };

    static string Scale(int percent) {
        int paths, modes;
        GetDisplayConfigBufferSizes(2, out paths, out modes);
        byte[] path = new byte[paths * 72], mode = new byte[modes * 64];
        int error = QueryDisplayConfig(2, ref paths, path, ref modes, mode, IntPtr.Zero);
        if (error != 0) return "no screen is told of, error " + error;
        var steps = new Steps();
        steps.Head = new Head { Type = -3, Size = Marshal.SizeOf(typeof(Steps)), AdapterLow = BitConverter.ToInt32(path, 0), AdapterHigh = BitConverter.ToInt32(path, 4), Id = BitConverter.ToInt32(path, 8) };
        error = DisplayConfigGetDeviceInfo(ref steps);
        if (error != 0) return "its steps are not told, error " + error;
        int recommended = -steps.Least, wanted = Array.IndexOf(Percents, percent);
        int to = Math.Max(steps.Least, Math.Min(steps.Most, wanted - recommended));
        var step = new Step { Head = steps.Head, To = to };
        step.Head.Type = -4; step.Head.Size = Marshal.SizeOf(typeof(Step));
        error = DisplayConfigSetDeviceInfo(ref step);
        return error != 0 ? "it does not take the step, error " + error : Percents[recommended + to] + " percent";
    }

    static int Main(string[] args) {
        var mode = new Mode(); mode.Size = (short)Marshal.SizeOf(typeof(Mode));
        EnumDisplaySettingsW(null, -1, ref mode);
        mode.Width = int.Parse(args[0]); mode.Height = int.Parse(args[1]); mode.Fields = 0x80000 | 0x100000;
        int changed = ChangeDisplaySettingsW(ref mode, 0);
        EnumDisplaySettingsW(null, -1, ref mode);
        string scale = Scale(int.Parse(args[2]));
        bool on = args.Length > 3;
        var contrast = new Contrast { Size = Marshal.SizeOf(typeof(Contrast)), Flags = on ? 1 : 0, Scheme = on ? "High Contrast Black" : "" };
        bool set = SystemParametersInfoW(0x43, contrast.Size, ref contrast, 2);
        Console.WriteLine(mode.Width + "x" + mode.Height + (changed == 0 ? "" : " (error " + changed + ")") + ", " + scale + (on ? ", high contrast " + set : ""));
        return 0;
    }
}
