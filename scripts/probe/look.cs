// Runs a program on a desktop of its own, which nobody sees, and works it by its page: run JS, save pictures.
using System; using System.Collections.Generic; using System.Drawing; using System.Drawing.Imaging; using System.IO; using System.Runtime.InteropServices; using System.Text; using System.Threading; using System.Reflection;
public static class Look {
  [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)] struct SI { public int cb; public string r, desktop, title; public int x,y,w,h,cx,cy,fill,flags; public short show, r2; public IntPtr r3, i, o, e; }
  [StructLayout(LayoutKind.Sequential)] struct PI { public IntPtr p, t; public int pid, tid; }
  [StructLayout(LayoutKind.Sequential)] public struct R { public int l,t,r,b; }
  [DllImport("user32", CharSet=CharSet.Unicode, SetLastError=true)] static extern IntPtr CreateDesktopW(string n, IntPtr a, IntPtr b, int f, uint acc, IntPtr s);
  [DllImport("user32", SetLastError=true)] static extern bool SetThreadDesktop(IntPtr d);
  [DllImport("kernel32", CharSet=CharSet.Unicode, SetLastError=true)] static extern bool CreateProcessW(string a, StringBuilder c, IntPtr x, IntPtr y, bool i, int f, IntPtr e, string d, ref SI s, out PI p);
  delegate bool EW(IntPtr h, IntPtr l);
  [DllImport("user32")] static extern bool EnumDesktopWindows(IntPtr d, EW f, IntPtr l);
  [DllImport("user32")] static extern bool EnumChildWindows(IntPtr d, EW f, IntPtr l);
  [DllImport("user32", CharSet=CharSet.Unicode)] static extern int GetClassNameW(IntPtr h, StringBuilder s, int n);
  [DllImport("user32", CharSet=CharSet.Unicode)] static extern int GetWindowTextW(IntPtr h, StringBuilder s, int n);
  [DllImport("user32")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32")] public static extern bool GetWindowRect(IntPtr h, out R r);
  [DllImport("user32")] public static extern bool GetClientRect(IntPtr h, out R r);
  [DllImport("user32")] static extern bool PrintWindow(IntPtr h, IntPtr dc, int f);
  [DllImport("user32", CharSet=CharSet.Unicode)] static extern int RegisterWindowMessageW(string s);
  [DllImport("user32")] static extern IntPtr SendMessageTimeoutW(IntPtr h, int m, IntPtr w, IntPtr l, int f, int t, out IntPtr r);
  [DllImport("user32")] public static extern bool PostMessageW(IntPtr h, int m, IntPtr w, IntPtr l);
  [DllImport("oleacc", PreserveSig=false)] [return: MarshalAs(UnmanagedType.IDispatch)] static extern object ObjectFromLresult(IntPtr r, [MarshalAs(UnmanagedType.LPStruct)] Guid iid, IntPtr w);
  [DllImport("kernel32")] static extern int WaitForSingleObject(IntPtr h, int t);
  [DllImport("kernel32")] static extern bool GetExitCodeProcess(IntPtr h, out int c);
  [DllImport("kernel32")] static extern bool TerminateProcess(IntPtr h, int c);
  [StructLayout(LayoutKind.Sequential)] struct GTI { public int cb, flags; public IntPtr a, f, c, m, ms, ca; public R r; }
  [DllImport("user32")] static extern bool GetGUIThreadInfo(int t, ref GTI g);
  [DllImport("user32")] static extern int GetWindowThreadProcessId(IntPtr h, IntPtr p);
  [DllImport("user32")] static extern int GetWindowLongW(IntPtr h, int i);
  [DllImport("user32")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32")] static extern bool AttachThreadInput(int a, int b, bool on);
  [DllImport("user32")] static extern bool SetKeyboardState(byte[] k);
  [DllImport("kernel32")] static extern int GetCurrentThreadId();
  [DllImport("user32")] static extern IntPtr SetFocus(IntPtr h);
  [DllImport("user32")] static extern IntPtr SetActiveWindow(IntPtr h);
  [DllImport("user32")] static extern bool SetForegroundWindow(IntPtr h);
  static string Desk = "vitre-look"; static IntPtr desk, proc; public static int Pid;
  public static void Start(string cmd) {
    desk = CreateDesktopW(Desk, IntPtr.Zero, IntPtr.Zero, 0, 0x10000000, IntPtr.Zero);
    
    var s = new SI(); s.cb = Marshal.SizeOf(s); s.desktop = Desk; PI p;
    if (!CreateProcessW(null, new StringBuilder(cmd), IntPtr.Zero, IntPtr.Zero, false, 0, IntPtr.Zero, null, ref s, out p)) throw new Exception("start " + Marshal.GetLastWin32Error());
    proc = p.p; Pid = p.pid;
  }
  public static bool Running() { return WaitForSingleObject(proc, 0) == 258; }
  public static int Exit(int ms) { WaitForSingleObject(proc, ms); int c; GetExitCodeProcess(proc, out c); return c; }
  public static void Kill() { TerminateProcess(proc, 99); }
  static string Cls(IntPtr h) { var s = new StringBuilder(200); GetClassNameW(h, s, 200); return s.ToString(); }
  static string Txt(IntPtr h) { var s = new StringBuilder(300); GetWindowTextW(h, s, 300); return s.ToString(); }
  public static string[] Windows() { var l = new List<string>(); EnumDesktopWindows(desk, (h, x) => { if (IsWindowVisible(h)) { R r; GetWindowRect(h, out r); l.Add(h + " " + Cls(h) + " \"" + Txt(h) + "\" " + (r.r-r.l) + "x" + (r.b-r.t)); } return true; }, IntPtr.Zero); return l.ToArray(); }
  public static IntPtr Find(string cls, string title) { IntPtr f = IntPtr.Zero; EnumDesktopWindows(desk, (h, x) => { if (IsWindowVisible(h) && Cls(h) == cls && (title == null || Txt(h) == title)) { f = h; return false; } return true; }, IntPtr.Zero); return f; }
  public static IntPtr Child(IntPtr p, string cls) { IntPtr f = IntPtr.Zero; EnumChildWindows(p, (h, x) => { if (Cls(h) == cls) { f = h; return false; } return true; }, IntPtr.Zero); return f; }
  public static object Js(string code) {
    IntPtr main = Find("#32770", "Vitre"); if (main == IntPtr.Zero) return "no window";
    IntPtr ie = Child(main, "Internet Explorer_Server"); if (ie == IntPtr.Zero) return "no page";
    IntPtr res; SendMessageTimeoutW(ie, RegisterWindowMessageW("WM_HTML_GETOBJECT"), IntPtr.Zero, IntPtr.Zero, 2, 5000, out res);
    object doc = ObjectFromLresult(res, new Guid("626FC520-A41E-11CF-A731-00A0C9082637"), IntPtr.Zero);
    var t = doc.GetType(); object body = t.InvokeMember("body", BindingFlags.GetProperty, null, doc, null); var bt = body.GetType();
    object el = t.InvokeMember("createElement", BindingFlags.InvokeMethod, null, doc, new object[] { "script" });
    el.GetType().InvokeMember("text", BindingFlags.SetProperty, null, el, new object[] { "try { document.body.setAttribute('data-out', String((function(){" + code + "})())) } catch (e) { document.body.setAttribute('data-out', 'JS ' + e.message) }" });
    bt.InvokeMember("appendChild", BindingFlags.InvokeMethod, null, body, new object[] { el });
    return bt.InvokeMember("getAttribute", BindingFlags.InvokeMethod, null, body, new object[] { "data-out" });
  }
  public static void Shot(IntPtr h, string file) {
    R r; GetWindowRect(h, out r); using (var b = new Bitmap(Math.Max(1, r.r-r.l), Math.Max(1, r.b-r.t))) { using (var g = Graphics.FromImage(b)) { IntPtr dc = g.GetHdc(); PrintWindow(h, dc, 2); g.ReleaseHdc(dc); } IntPtr ie = Child(h, "Internet Explorer_Server"); if (ie != IntPtr.Zero) { R q; GetWindowRect(ie, out q); using (var c = new Bitmap(q.r-q.l, q.b-q.t)) { using (var g = Graphics.FromImage(c)) { IntPtr dc = g.GetHdc(); PrintWindow(ie, dc, 0); g.ReleaseHdc(dc); } using (var g = Graphics.FromImage(b)) g.DrawImage(c, q.l-r.l, q.t-r.t); } } b.Save(file, ImageFormat.Png); }
  }

  // steps: one a line. wait MS | js CODE | shot FILE | shotof CLASS FILE | windows | until JS-TRUE | exit MS | post CLASS MSG W L
  // The first one starts itself again on the hidden desktop, as COM ties a thread to its desktop.
  [STAThread] public static int Main(string[] a) {
    string log = a[2] + "\\log.txt"; Desk = "look-" + Path.GetFileName(a[2]);
    if (a.Length == 3) {
      File.Delete(log); var d = CreateDesktopW(Desk, IntPtr.Zero, IntPtr.Zero, 0, 0x10000000, IntPtr.Zero);
      var s = new SI(); s.cb = Marshal.SizeOf(s); s.desktop = Desk; PI p; var me = Assembly.GetExecutingAssembly().Location;
      if (!CreateProcessW(null, new StringBuilder("\"" + me + "\" \"" + a[0] + "\" \"" + a[1].Replace("\"", "\\\"") + "\" \"" + a[2] + "\" inside"), IntPtr.Zero, IntPtr.Zero, false, 0x08000000, IntPtr.Zero, null, ref s, out p)) { Console.WriteLine("start " + Marshal.GetLastWin32Error()); return 1; }
      WaitForSingleObject(p.p, -1); Console.Write(File.Exists(log) ? File.ReadAllText(log) : "no log"); int c; GetExitCodeProcess(p.p, out c); return c;
    }
    var w = new StreamWriter(log) { AutoFlush = true }; Console.SetOut(w); int code = 0;
    try { Go(a); } catch (Exception e) { Console.WriteLine("ERROR " + e.Message + (e.InnerException != null ? " / " + e.InnerException.Message : "")); code = 1; }
    finally { if (proc != IntPtr.Zero && Running()) { Console.WriteLine("stopped it"); Kill(); } w.Close(); }
    return code;
  }
  static void Go(string[] a) {
    Start(a[1]); var clock = System.Diagnostics.Stopwatch.StartNew();
    foreach (var raw in File.ReadAllLines(a[0])) { var line = raw.Trim(); if (line == "" || line[0] == '#') continue; int n = line.IndexOf(' '); string w = n < 0 ? line : line.Substring(0, n), x = n < 0 ? "" : line.Substring(n + 1);
      if (w == "wait") Thread.Sleep(int.Parse(x));
      else if (w == "js") Console.WriteLine(clock.ElapsedMilliseconds + " " + Js(x));
      else if (w == "windows") foreach (var l in Windows()) Console.WriteLine("  " + l);
      else if (w == "window") { while (Find("#32770", "Vitre") == IntPtr.Zero && clock.ElapsedMilliseconds < 15000) Thread.Sleep(20); Console.WriteLine("window after " + clock.ElapsedMilliseconds); }
      else if (w == "until") { string v = ""; for (int i = 0; i < 100; i++) { v = "" + Js(x); if (v != "" && v != "false" && v != "null" && (v != "no page" || i > 20)) break; Thread.Sleep(100); } Console.WriteLine(clock.ElapsedMilliseconds + " until: " + v); }
      else if (w == "shot") Shot(Find("#32770", "Vitre"), a[2] + "\\" + x + ".png");
      else if (w == "film") { var p = x.Split('|'); int many = int.Parse(p[1]), ms = int.Parse(p[2]); for (int i = 0; i < many; i++) { long at = clock.ElapsedMilliseconds; Shot(Find("#32770", "Vitre"), a[2] + "\\" + p[0] + "-" + at.ToString("D6") + ".png"); int left = ms - (int)(clock.ElapsedMilliseconds - at); if (left > 0) Thread.Sleep(left); } }
      else if (w == "pressed") { var h = Find("#32770", "Vitre"); int t = GetWindowThreadProcessId(h, IntPtr.Zero); AttachThreadInput(GetCurrentThreadId(), t, true); var k = new byte[256]; k[1] = (byte)(x == "1" ? 0x80 : 0); bool ok = SetKeyboardState(k); if (x != "1") AttachThreadInput(GetCurrentThreadId(), t, false); Console.WriteLine("button " + x + " " + ok); }
      else if (w == "focus") { var h = Find("#32770", "Vitre"); AttachThreadInput(GetCurrentThreadId(), GetWindowThreadProcessId(h, IntPtr.Zero), true); SetForegroundWindow(h); SetActiveWindow(h); SetFocus(Child(h, "Internet Explorer_Server")); }
      else if (w == "inmove") { var g = new GTI(); g.cb = Marshal.SizeOf(g); var h = Find("#32770", "Vitre"); GetGUIThreadInfo(GetWindowThreadProcessId(h, IntPtr.Zero), ref g); R q; GetWindowRect(h, out q); Console.WriteLine("at " + q.l + "," + q.t + " being moved " + ((g.flags & 2) != 0) + ", minimized " + IsIconic(h) + ", style " + GetWindowLongW(h, -16).ToString("x")); }
      else if (w == "cpu") Console.WriteLine(clock.ElapsedMilliseconds + " cpu ms " + (int)System.Diagnostics.Process.GetProcessById(Pid).TotalProcessorTime.TotalMilliseconds);
      else if (w == "shotof") { var p = x.Split('|'); var h = Find(p[0], p[1] == "" ? null : p[1]); Console.WriteLine("shotof " + h); if (h != IntPtr.Zero) Shot(h, a[2] + "\\" + p[2] + ".png"); }
      else if (w == "post") { var p = x.Split('|'); var h = Find(p[0], p[1] == "" ? null : p[1]); PostMessageW(p[2] == "" ? h : Child(h, p[2]), int.Parse(p[3]), (IntPtr)int.Parse(p[4]), (IntPtr)int.Parse(p[5])); }
      else if (w == "words") EnumDesktopWindows(desk, (h, l) => { if (IsWindowVisible(h) && Cls(h) == "#32770") { Console.WriteLine("  [" + Txt(h) + "]"); EnumChildWindows(h, (c, m) => { if (Cls(c) == "Static" && Txt(c) != "") Console.WriteLine("    " + Txt(c)); return true; }, IntPtr.Zero); } return true; }, IntPtr.Zero);
      else if (w == "exit") Console.WriteLine("exit " + Exit(int.Parse(x)) + " running " + Running());
      else throw new Exception("what is " + w);
    }
  }
}
