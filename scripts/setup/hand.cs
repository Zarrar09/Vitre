// Works the window of Vitre's setup for hand.mjs: runs script in its page and saves pictures of it.
// Each line that comes in is one order, and each gets one line back: "ok ..." or "no ...".
//
//   js CODE       the body of a function; what it returns comes back
//   picture FILE  the window as it is drawn
//   windows       what stands on the screen, for when something is in the way
//
// The page is drawn by Internet Explorer, which hands out its document when it is asked by a message.
// Kept to C# 5, the newest that the compiler knows which every Windows brings along.
using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;

static class Hand {
    const string WINDOW = "#32770", TITLE = "Vitre", PAGE = "Internet Explorer_Server", ANSWER = "data-hand";
    static readonly Guid Document = new Guid("626FC520-A41E-11CF-A731-00A0C9082637"); // IHTMLDocument

    struct Box { public int Left, Top, Right, Bottom; }
    delegate bool Seen(IntPtr window, IntPtr more);

    [DllImport("user32")] static extern bool EnumWindows(Seen seen, IntPtr more);
    [DllImport("user32")] static extern bool EnumChildWindows(IntPtr parent, Seen seen, IntPtr more);
    [DllImport("user32")] static extern bool IsWindowVisible(IntPtr window);
    [DllImport("user32")] static extern bool GetWindowRect(IntPtr window, out Box box);
    [DllImport("user32")] static extern bool SetProcessDPIAware();
    [DllImport("user32")] static extern bool SystemParametersInfoW(int what, int size, out Box box, int how);
    [DllImport("user32")] static extern bool PrintWindow(IntPtr window, IntPtr onto, int how);
    [DllImport("user32", CharSet = CharSet.Unicode)] static extern int GetClassNameW(IntPtr window, StringBuilder text, int room);
    [DllImport("user32", CharSet = CharSet.Unicode)] static extern int GetWindowTextW(IntPtr window, StringBuilder text, int room);
    [DllImport("user32", CharSet = CharSet.Unicode)] static extern int RegisterWindowMessageW(string name);
    [DllImport("user32")] static extern IntPtr SendMessageTimeoutW(IntPtr window, int message, IntPtr w, IntPtr l, int how, int ms, out IntPtr answer);
    [DllImport("oleacc", PreserveSig = false)] [return: MarshalAs(UnmanagedType.IDispatch)]
    static extern object ObjectFromLresult(IntPtr answer, [MarshalAs(UnmanagedType.LPStruct)] Guid what, IntPtr w);

    static string ClassOf(IntPtr window) { var text = new StringBuilder(200); GetClassNameW(window, text, text.Capacity); return text.ToString(); }
    static string TitleOf(IntPtr window) { var text = new StringBuilder(300); GetWindowTextW(window, text, text.Capacity); return text.ToString(); }

    static IntPtr Window() {
        var found = IntPtr.Zero;
        EnumWindows((window, more) => {
            if (IsWindowVisible(window) && ClassOf(window) == WINDOW && TitleOf(window) == TITLE) found = window;
            return found == IntPtr.Zero;
        }, IntPtr.Zero);
        if (found == IntPtr.Zero) throw new Exception("no window");
        return found;
    }

    static IntPtr Page() {
        var found = IntPtr.Zero;
        EnumChildWindows(Window(), (window, more) => { if (ClassOf(window) == PAGE) found = window; return found == IntPtr.Zero; }, IntPtr.Zero);
        if (found == IntPtr.Zero) throw new Exception("no page");
        return found;
    }

    static object Call(object on, string name, params object[] with) { return on.GetType().InvokeMember(name, BindingFlags.InvokeMethod, null, on, with); }
    static object Get(object on, string name) { return on.GetType().InvokeMember(name, BindingFlags.GetProperty, null, on, null); }
    static void Set(object on, string name, object to) { on.GetType().InvokeMember(name, BindingFlags.SetProperty, null, on, new[] { to }); }

    static string Run(string code) {
        IntPtr answer;
        SendMessageTimeoutW(Page(), RegisterWindowMessageW("WM_HTML_GETOBJECT"), IntPtr.Zero, IntPtr.Zero, 2, 5000, out answer);
        object page = ObjectFromLresult(answer, Document, IntPtr.Zero), body = Get(page, "body"), script = Call(page, "createElement", "script");
        Set(script, "text", "document.body.setAttribute('" + ANSWER + "', (function () { try { return 'ok ' + (function () { " + code + " }()); } catch (e) { return 'no ' + e.message; } }()))");
        Call(body, "appendChild", script);
        Call(body, "removeChild", script);
        return (string)Call(body, "getAttribute", ANSWER);
    }

    // The page does not draw itself into a picture of the whole window, so it is laid over it.
    static Bitmap PictureOf(IntPtr window, int how, out Box box) {
        GetWindowRect(window, out box);
        var picture = new Bitmap(box.Right - box.Left, box.Bottom - box.Top);
        using (var onto = Graphics.FromImage(picture)) {
            var handle = onto.GetHdc();
            PrintWindow(window, handle, how);
            onto.ReleaseHdc(handle);
        }
        return picture;
    }

    static string Picture(string file) {
        Box all, part;
        using (var window = PictureOf(Window(), 2, out all))
        using (var page = PictureOf(Page(), 0, out part)) {
            using (var onto = Graphics.FromImage(window)) onto.DrawImage(page, part.Left - all.Left, part.Top - all.Top);
            window.Save(file, ImageFormat.Png);
        }
        return "ok";
    }

    static string Windows() {
        var all = new StringBuilder("ok");
        EnumWindows((window, more) => {
            if (IsWindowVisible(window) && TitleOf(window) != "") all.Append(" [" + ClassOf(window) + ": " + TitleOf(window) + "]");
            return true;
        }, IntPtr.Zero);
        return all.ToString();
    }

    // Where the window is, and the room that the taskbar leaves it.
    static string Place() {
        Box box, room;
        GetWindowRect(Window(), out box);
        SystemParametersInfoW(0x30, 0, out room, 0);
        return string.Join(" ", new[] { "ok", "" + box.Left, "" + box.Top, "" + box.Right, "" + box.Bottom, "" + room.Left, "" + room.Top, "" + room.Right, "" + room.Bottom });
    }

    static string Do(string order, string with) {
        switch (order) {
            case "js": return Run(with);
            case "picture": return Picture(with);
            case "windows": return Windows();
            case "place": return Place();
            default: return "no such order: " + order;
        }
    }

    [STAThread]
    static void Main() {
        SetProcessDPIAware();                            // or Windows tells it sizes of a smaller screen
        Console.InputEncoding = Console.OutputEncoding = new UTF8Encoding(false);
        for (string line; (line = Console.ReadLine()) != null;) {
            var at = line.IndexOf(' ');
            string answer;
            try { answer = Do(at < 0 ? line : line.Substring(0, at), at < 0 ? "" : line.Substring(at + 1)); }
            catch (Exception e) { answer = "no " + (e.InnerException ?? e).Message; }
            Console.WriteLine(answer.Replace("\r", " ").Replace("\n", " "));
        }
    }
}
