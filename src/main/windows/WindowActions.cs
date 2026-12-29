using System.IO;
using System.Windows.Automation;
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;

internal static partial class SideKickWindows {
  [StructLayout(LayoutKind.Sequential)] public struct Point { public int X, Y; public Point(int x, int y) { X = x; Y = y; } }
  [DllImport("user32.dll")] static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(Point p);
  [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr h, uint flags);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool BringWindowToTop(IntPtr h);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, IntPtr p);
  [DllImport("user32.dll")] static extern bool AttachThreadInput(uint a, uint b, bool attach);
  [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int c);
  [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int w, int t, uint f);
  [DllImport("user32.dll")] static extern bool PrintWindow(IntPtr h, IntPtr dc, uint flags);
  [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr h, int i);
  [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] static extern bool GetCursorPos(out Point p);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int a, out int v, int n);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int a, out Rect v, int n);
  [StructLayout(LayoutKind.Sequential)] struct MouseInput { public int X, Y, Data; public uint Flags, Time; public IntPtr Extra; }
  [StructLayout(LayoutKind.Sequential)] struct KeyInput { public ushort Vk, Scan; public uint Flags, Time; public IntPtr Extra; }
  [StructLayout(LayoutKind.Explicit)] struct Input { [FieldOffset(0)] public int Type; [FieldOffset(8)] public MouseInput Mouse; [FieldOffset(8)] public KeyInput Key; }
  [DllImport("user32.dll")] static extern uint SendInput(uint n, Input[] i, int size);
  [DllImport("user32.dll")] static extern uint MapVirtualKey(uint c, uint t);
  [DllImport("user32.dll")] static extern int GetSystemMetrics(int i);
  [DllImport("user32.dll")] static extern bool OpenClipboard(IntPtr h);
  [DllImport("user32.dll")] static extern bool CloseClipboard();
  [DllImport("user32.dll")] static extern bool EmptyClipboard();
  [DllImport("user32.dll")] static extern IntPtr GetClipboardData(uint f);
  [DllImport("user32.dll")] static extern IntPtr SetClipboardData(uint f, IntPtr h);
  [DllImport("user32.dll")] static extern uint EnumClipboardFormats(uint f);
  [DllImport("user32.dll")] static extern bool IsClipboardFormatAvailable(uint f);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern uint RegisterClipboardFormat(string name);
  [DllImport("user32.dll")] static extern uint GetClipboardSequenceNumber();
  [DllImport("user32.dll")] static extern IntPtr GetClipboardOwner();
  [DllImport("kernel32.dll")] static extern IntPtr GlobalAlloc(uint f, UIntPtr n);
  [DllImport("kernel32.dll")] static extern IntPtr GlobalLock(IntPtr h);
  [DllImport("kernel32.dll")] static extern bool GlobalUnlock(IntPtr h);
  [DllImport("kernel32.dll")] static extern UIntPtr GlobalSize(IntPtr h);
  delegate bool MonitorProc(IntPtr m, IntPtr dc, IntPtr r, IntPtr d);
  [DllImport("user32.dll")] static extern bool EnumDisplayMonitors(IntPtr dc, IntPtr clip, MonitorProc f, IntPtr d);
  [StructLayout(LayoutKind.Sequential)] struct MonitorInfo { public int Size; public Rect Monitor, Work; public int Flags; }
  [DllImport("user32.dll")] static extern bool GetMonitorInfo(IntPtr m, ref MonitorInfo i);
  [DllImport("user32.dll")] static extern bool GetWindowDisplayAffinity(IntPtr h, out uint a);
  const uint WM_KEYDOWN = 0x0100, WM_KEYUP = 0x0101, WM_CHAR = 0x0102, WM_MOUSEWHEEL = 0x020A;
  const int VK_PRIOR = 0x21, VK_NEXT = 0x22;
  // Some Electron apps have no separate page window, and take keys on their main one.
  static IntPtr ChromiumPage(long window) {
    IntPtr top = new IntPtr(window);
    IntPtr page = Child(top, "Chrome_RenderWidgetHostHWND");
    if (page != IntPtr.Zero) return page;
    return ClassOf(top).StartsWith("Chrome_WidgetWin") ? top : IntPtr.Zero;
  }
  static void Key(IntPtr page, int vk) {
    PostMessage(page, WM_KEYDOWN, new IntPtr(vk), new IntPtr(1));
    PostMessage(page, WM_KEYUP, new IntPtr(vk), new IntPtr(unchecked((int)0xC0000001)));
  }
  public static bool SendText(long window, string text) {
    IntPtr page = ChromiumPage(window);
    if (page == IntPtr.Zero) return false;
    foreach (char c in text.Replace("\r\n", "\r").Replace('\n', '\r')) PostMessage(page, WM_CHAR, new IntPtr(c), new IntPtr(1));
    return true;
  }
  public static bool SendKey(long window, int vk) {
    IntPtr page = ChromiumPage(window);
    if (page == IntPtr.Zero) return false;
    Key(page, vk);
    return true;
  }
  public static bool SendWheel(long window, bool down, int ticks, int x, int y) {
    IntPtr site = Child(new IntPtr(window), "InputSiteWindowClass");
    if (site != IntPtr.Zero) {
      IntPtr wheel = new IntPtr((down ? -120 : 120) << 16);
      IntPtr point = new IntPtr((y << 16) | (x & 0xffff));
      for (int i = 0; i < ticks; i++) PostMessage(site, WM_MOUSEWHEEL, wheel, point);
      return true;
    }
    // Keys scroll a page with its own window. Docker Desktop's main window took them and didn't move.
    IntPtr page = Child(new IntPtr(window), "Chrome_RenderWidgetHostHWND");
    if (page == IntPtr.Zero) return false;
    for (int i = 0; i < Math.Max(1, (ticks + 2) / 3); i++) Key(page, down ? VK_NEXT : VK_PRIOR);
    return true;
  }
  // Measured on Docker Desktop: with no separate page window, a click posted to it never lands, and
  // can still pull the app forward.
  public static bool IgnoresPostedClicks(long window) {
    IntPtr top = new IntPtr(window);
    return ClassOf(top).StartsWith("Chrome_WidgetWin")
      && Child(top, "Chrome_RenderWidgetHostHWND") == IntPtr.Zero
      && Child(top, "InputSiteWindowClass") == IntPtr.Zero;
  }
  // Windows a person could see: not hidden, minimized, on another desktop, or without a title.
  public static string WindowsOf(uint pid) {
    StringBuilder all = new StringBuilder();
    EnumWindows(delegate(IntPtr h, IntPtr l) {
      Rect r;
      int cloaked;
      IntPtr storeApp = StoreAppWindow(h);
      if (OwnerOf(storeApp != IntPtr.Zero ? storeApp : h) != pid || !IsWindowVisible(h) || IsIconic(h) || !GetWindowRect(h, out r)) return true;
      if (DwmGetWindowAttribute(h, 14, out cloaked, 4) == 0 && cloaked != 0) return true;
      // What shows: a window's own rectangle has invisible borders, which pictures of it leave out.
      Rect frame;
      if (DwmGetWindowAttribute(h, 9, out frame, 16) == 0) r = frame;
      StringBuilder title = new StringBuilder(512);
      GetWindowText(h, title, 512);
      string text = title.ToString().Replace('\r', ' ').Replace('\n', ' ').Replace('\u0001', ' ');
      if (text == "" || text == "Program Manager" || IsPopup(h, true)) return true;
      all.Append(h.ToInt64()).Append(',').Append(OwnerOf(h)).Append(',').Append(r.L).Append(',').Append(r.T).Append(',').Append(r.R - r.L).Append(',').Append(r.B - r.T).Append(',').Append(text).Append('\u0001');
      return true;
    }, IntPtr.Zero);
    return all.ToString();
  }
  // A menu or dropdown rather than a dialog. WinUI's are titled PopupHost, so a title doesn't settle it,
  // and a dialog is the one with a title bar. A window with neither is the app's own business.
  static bool IsPopup(IntPtr h, bool titled) {
    if ((GetWindowLong(h, -16) & 0x00C00000) == 0x00C00000) return false;
    string name = ClassOf(h);
    if (name == "#32768" || name.Contains("Popup")) return true;
    return !titled && GetWindow(h, 4) != IntPtr.Zero;
  }
  // A picture of the app leaves these out. Each is drawn here, wherever it is and whatever covers it,
  // as "x,y,width,height,png", bottom-most first.
  public static string Popups(long window) {
    IntPtr main = new IntPtr(window);
    uint pid = OwnerOf(main);
    IntPtr mainStoreApp = StoreAppWindow(main);
    uint appPid = mainStoreApp != IntPtr.Zero ? OwnerOf(mainStoreApp) : pid;
    Rect m;
    if (!GetWindowRect(main, out m)) return "";
    long mainArea = (long)(m.R - m.L) * (m.B - m.T);
    List<string> found = new List<string>();
    EnumWindows(delegate(IntPtr h, IntPtr l) {
      if (h == main || found.Count >= 6 || !IsWindowVisible(h) || IsIconic(h)) return true;
      if (OwnerOf(h) != pid && OwnerOf(h) != appPid) return true;
      StringBuilder title = new StringBuilder(2);
      GetWindowText(h, title, 2);
      int cloaked;
      if (!IsPopup(h, title.Length > 0) || (DwmGetWindowAttribute(h, 14, out cloaked, 4) == 0 && cloaked != 0)) return true;
      Rect r;
      if (!GetWindowRect(h, out r)) return true;
      int w = r.R - r.L, t = r.B - r.T;
      // Anything nearly as big as the app is more likely a clear overlay, which would hide it.
      if (w <= 0 || t <= 0 || (long)w * t * 10 > mainArea * 8) return true;
      if (r.R <= m.L || r.L >= m.R || r.B <= m.T || r.T >= m.B) return true;
      using (System.Drawing.Bitmap picture = new System.Drawing.Bitmap(w, t))
      using (System.Drawing.Graphics g = System.Drawing.Graphics.FromImage(picture))
      using (MemoryStream png = new MemoryStream()) {
        IntPtr dc = g.GetHdc();
        bool drawn = PrintWindow(h, dc, 2);
        g.ReleaseHdc(dc);
        if (drawn) {
          picture.Save(png, System.Drawing.Imaging.ImageFormat.Png);
          found.Insert(0, r.L + "," + r.T + "," + w + "," + t + "," + Convert.ToBase64String(png.ToArray()));
        }
      }
      return true;
    }, IntPtr.Zero);
    return string.Join(";", found);
  }
  // Dialogs a window owns, in the same form as WindowsOf. Chrome shows its folder picker from another of
  // its processes, which owns no window of its own, so going by process doesn't find it.
  public static string OwnedBy(long window) {
    IntPtr main = new IntPtr(window);
    StringBuilder all = new StringBuilder();
    EnumWindows(delegate(IntPtr h, IntPtr l) {
      Rect r;
      if (GetWindow(h, 4) != main || !IsWindowVisible(h) || !GetWindowRect(h, out r)) return true;
      StringBuilder title = new StringBuilder(512);
      GetWindowText(h, title, 512);
      string text = title.ToString().Replace('\r', ' ').Replace('\n', ' ').Replace('\u0001', ' ');
      if (text == "" || IsPopup(h, true)) return true;
      all.Append(h.ToInt64()).Append(',').Append(OwnerOf(h)).Append(',').Append(r.L).Append(',').Append(r.T).Append(',').Append(r.R - r.L).Append(',').Append(r.B - r.T).Append(',').Append(text).Append('\u0001');
      return true;
    }, IntPtr.Zero);
    return all.ToString();
  }
  public static bool CloseWindow(long window) { return PostMessage(new IntPtr(window), 0x0010, IntPtr.Zero, IntPtr.Zero); }
  // A minimized app can't be read or clicked. This brings its largest window back behind everything
  // else, without focus, so nothing changes for whoever is using the computer. 0 if it has none.
  public static long RestoreBehind(uint pid) {
    IntPtr found = IntPtr.Zero;
    EnumWindows(delegate(IntPtr h, IntPtr l) {
      IntPtr storeApp = StoreAppWindow(h);
      if (OwnerOf(storeApp != IntPtr.Zero ? storeApp : h) == pid && found == IntPtr.Zero && IsWindowVisible(h) && IsIconic(h)) {
        StringBuilder title = new StringBuilder(2);
        GetWindowText(h, title, 2);
        if (title.Length > 0) found = h;
      }
      return true;
    }, IntPtr.Zero);
    if (found == IntPtr.Zero) return 0;
    IntPtr bottom = new IntPtr(1);
    // No move, no resize, no activate.
    SetWindowPos(found, bottom, 0, 0, 0, 0, 0x13);
    ShowWindow(found, 4);
    SetWindowPos(found, bottom, 0, 0, 0, 0, 0x13);
    return found.ToInt64();
  }
  public static bool MinimizeAgain(long window) { return ShowWindow(new IntPtr(window), 7); }
  public static string Pointer() {
    Point at;
    return GetCursorPos(out at) ? at.X + "," + at.Y : "";
  }
  public static bool PointerTo(int x, int y) { return SetCursorPos(x, y); }
  // What is still held when this helper ends gets let go, or the user would be left with it stuck.
  static readonly HashSet<int> HeldKeys = new HashSet<int>();
  static string HeldButton = null;
  static uint ButtonFlag(string button, bool down) {
    // These flags mean the physical button, so a swapped mouse would get the other one.
    bool swapped = GetSystemMetrics(23) != 0;
    string real = button == "middle" ? button : (button == "right") != swapped ? "right" : "left";
    uint press = real == "right" ? 0x8u : real == "middle" ? 0x20u : 0x2u;
    return down ? press : press * 2;
  }
  public static bool MouseButton(string button, bool down) {
    Input[] input = new Input[1];
    input[0].Type = 0;
    input[0].Mouse.Flags = ButtonFlag(button, down);
    bool sent = SendInput(1, input, Marshal.SizeOf(typeof(Input))) == 1;
    if (sent) HeldButton = down ? button : null;
    return sent;
  }
  public static bool KeyState(int vk, bool down) {
    // The arrows and the block above them are "extended" keys, which an app can tell from the keypad.
    bool extended = vk >= 0x21 && vk <= 0x2E;
    Input[] input = new Input[1];
    input[0].Type = 1;
    input[0].Key.Vk = (ushort)vk;
    input[0].Key.Scan = (ushort)MapVirtualKey((uint)vk, 0);
    input[0].Key.Flags = (extended ? 1u : 0u) | (down ? 0u : 2u);
    bool sent = SendInput(1, input, Marshal.SizeOf(typeof(Input))) == 1;
    if (sent && down) HeldKeys.Add(vk);
    if (sent && !down) HeldKeys.Remove(vk);
    return sent;
  }
  public static void LetGoOfEverything() {
    if (HeldButton != null) MouseButton(HeldButton, false);
    foreach (int vk in new List<int>(HeldKeys)) KeyState(vk, false);
  }
  static readonly string[] NotForHistory = { "ExcludeClipboardContentFromMonitorProcessing", "CanIncludeInClipboardHistory", "CanUploadToCloudClipboard" };
  static Dictionary<uint, byte[]> SavedClipboard = null;
  const long MaxSavedClipboard = 64L * 1024 * 1024;
  static bool OpenBoard() {
    for (int i = 0; i < 20; i++) {
      if (OpenClipboard(IntPtr.Zero)) return true;
      System.Threading.Thread.Sleep(25);
    }
    return false;
  }
  static IntPtr Global(byte[] data) {
    IntPtr h = GlobalAlloc(2, new UIntPtr((ulong)Math.Max(data.Length, 1)));
    IntPtr to = GlobalLock(h);
    Marshal.Copy(data, 0, to, data.Length);
    GlobalUnlock(h);
    return h;
  }
  // Marked this way, it stays out of the clipboard history and of other devices. The history already
  // has whatever the user copied themselves, and a password put back must not arrive there as new.
  static void MarkNotForHistory() {
    foreach (string name in NotForHistory) SetClipboardData(RegisterClipboardFormat(name), Global(new byte[4]));
  }
  // What a password manager marks: its copies are meant for one paste, and not for anything watching.
  static bool MarkedPrivate() {
    if (IsClipboardFormatAvailable(RegisterClipboardFormat("ExcludeClipboardContentFromMonitorProcessing"))) return true;
    if (IsClipboardFormatAvailable(RegisterClipboardFormat("Clipboard Viewer Ignore"))) return true;
    uint history = RegisterClipboardFormat("CanIncludeInClipboardHistory");
    if (!IsClipboardFormatAvailable(history) || !OpenBoard()) return false;
    try {
      IntPtr from = GlobalLock(GetClipboardData(history));
      if (from == IntPtr.Zero) return false;
      int allowed = Marshal.ReadInt32(from);
      GlobalUnlock(GetClipboardData(history));
      return allowed == 0;
    } finally { CloseClipboard(); }
  }
  // As "sequence,owner,has text,private".
  public static string ClipboardInfo() {
    return GetClipboardSequenceNumber() + "," + OwnerOf(GetClipboardOwner()) + "," + (IsClipboardFormatAvailable(13) ? 1 : 0) + "," + (MarkedPrivate() ? 1 : 0);
  }
  // As "sequence,text in base64", checked as it is read, since what it holds can change at any time.
  public static string ClipboardText(bool evenPrivate) {
    if (!evenPrivate && MarkedPrivate()) return "";
    if (!OpenBoard()) return "";
    try {
      IntPtr h = GetClipboardData(13);
      if (h == IntPtr.Zero) return "";
      string text = Marshal.PtrToStringUni(GlobalLock(h));
      GlobalUnlock(h);
      return GetClipboardSequenceNumber() + "," + Convert.ToBase64String(Encoding.UTF8.GetBytes(text ?? ""));
    } finally { CloseClipboard(); }
  }
  // The clipboard's new sequence number, or 0.
  public static long ClipboardWrite(string base64, bool notForHistory) {
    if (!OpenBoard()) return 0;
    try {
      if (!EmptyClipboard()) return 0;
      byte[] text = Encoding.Unicode.GetBytes(Encoding.UTF8.GetString(Convert.FromBase64String(base64)) + "\0");
      SetClipboardData(13, Global(text));
      if (notForHistory) MarkNotForHistory();
    } finally { CloseClipboard(); }
    return GetClipboardSequenceNumber();
  }
  // Keeps what is there, in this helper only. Formats that aren't plain memory are left out: Windows
  // makes those again from the ones that are, as it does a bitmap from its DIB.
  public static bool ClipboardSave() {
    if (!OpenBoard()) return false;
    try {
      Dictionary<uint, byte[]> saved = new Dictionary<uint, byte[]>();
      long total = 0;
      uint format = 0;
      while ((format = EnumClipboardFormats(format)) != 0) {
        bool handle = format == 2 || format == 3 || format == 9 || format == 14 || format == 0x80 || format == 0x82 || format == 0x83 || format == 0x8E;
        if (handle || (format >= 0x200 && format <= 0x3FF)) continue;
        IntPtr h = GetClipboardData(format);
        if (h == IntPtr.Zero) continue;
        IntPtr from = GlobalLock(h);
        if (from == IntPtr.Zero) continue;
        long size = (long)GlobalSize(h).ToUInt64();
        total += size;
        if (total > MaxSavedClipboard) { GlobalUnlock(h); return false; }
        byte[] data = new byte[size];
        Marshal.Copy(from, data, 0, data.Length);
        GlobalUnlock(h);
        saved[format] = data;
      }
      SavedClipboard = saved;
      return true;
    } finally { CloseClipboard(); }
  }
  // Only if the clipboard is as the agent left it. If not, the user has copied something since.
  public static bool ClipboardRestore(long sequence) {
    Dictionary<uint, byte[]> saved = SavedClipboard;
    SavedClipboard = null;
    if (saved == null || GetClipboardSequenceNumber() != sequence || !OpenBoard()) return false;
    try {
      if (!EmptyClipboard()) return false;
      foreach (KeyValuePair<uint, byte[]> item in saved) SetClipboardData(item.Key, Global(item.Value));
      MarkNotForHistory();
      return true;
    } finally { CloseClipboard(); }
  }
  public static void ClipboardForget() { SavedClipboard = null; }
  static List<Rect> Monitors() {
    List<Rect> primary = new List<Rect>(), others = new List<Rect>();
    EnumDisplayMonitors(IntPtr.Zero, IntPtr.Zero, delegate(IntPtr m, IntPtr dc, IntPtr r, IntPtr d) {
      MonitorInfo info = new MonitorInfo();
      info.Size = Marshal.SizeOf(typeof(MonitorInfo));
      if (GetMonitorInfo(m, ref info)) ((info.Flags & 1) != 0 ? primary : others).Add(info.Monitor);
      return true;
    }, IntPtr.Zero);
    primary.AddRange(others);
    return primary;
  }
  // Front first. A window that can't say what it is counts as one to hide.
  static void ScreenWindows(Rect area, HashSet<string> hidden, List<Rect> blank, List<string> rows) {
    EnumWindows(delegate(IntPtr h, IntPtr l) {
      Rect r;
      int cloaked;
      uint affinity;
      if (!IsWindowVisible(h) || IsIconic(h) || !GetWindowRect(h, out r)) return true;
      if (DwmGetWindowAttribute(h, 14, out cloaked, 4) == 0 && cloaked != 0) return true;
      // Already left out of any capture. SideKick's glow is one, and blanking it would hide the app under it.
      if (GetWindowDisplayAffinity(h, out affinity) && affinity != 0) return true;
      if (r.R <= area.L || r.L >= area.R || r.B <= area.T || r.T >= area.B) return true;
      IntPtr storeApp = StoreAppWindow(h);
      string path = PathOf(OwnerOf(storeApp != IntPtr.Zero ? storeApp : h));
      bool hide = path == null || hidden.Contains(Path.GetFileNameWithoutExtension(path).ToLowerInvariant());
      if (hide) blank.Add(r);
      StringBuilder title = new StringBuilder(32);
      GetWindowText(h, title, 32);
      if (title.Length > 0 && title.ToString() != "Program Manager" && GetWindow(h, 4) == IntPtr.Zero && !IsPopup(h, true))
        rows.Add((path ?? "") + "|" + r.L + "|" + r.T + "|" + r.R + "|" + r.B + "|" + (hide ? 1 : 0));
      return true;
    }, IntPtr.Zero);
  }
  // As "index,count,x,y,width,height,picture width,picture height;apps in base64;png in base64". The
  // windows are listed before and after the copy, so one opening meanwhile is blanked as well, and every
  // pixel of what is hidden is gone before anything leaves this helper. Covered parts are blanked too:
  // a clear overlay above a window would otherwise count as covering it.
  public static string Screen(int display, int maxWidth, string hiddenNames) {
    List<Rect> monitors = Monitors();
    if (display < 0 || display >= monitors.Count) return "";
    Rect area = monitors[display];
    HashSet<string> hidden = new HashSet<string>(hiddenNames.Split(','));
    List<Rect> blank = new List<Rect>();
    List<string> rows = new List<string>();
    ScreenWindows(area, hidden, blank, rows);
    int w = area.R - area.L, t = area.B - area.T;
    using (System.Drawing.Bitmap full = new System.Drawing.Bitmap(w, t))
    using (System.Drawing.Graphics g = System.Drawing.Graphics.FromImage(full)) {
      g.CopyFromScreen(area.L, area.T, 0, 0, new System.Drawing.Size(w, t));
      ScreenWindows(area, hidden, blank, new List<string>());
      using (System.Drawing.SolidBrush fill = new System.Drawing.SolidBrush(System.Drawing.Color.FromArgb(58, 58, 66)))
      using (System.Drawing.SolidBrush ink = new System.Drawing.SolidBrush(System.Drawing.Color.White))
      using (System.Drawing.Font font = new System.Drawing.Font("Segoe UI", Math.Max(14, w / 70), System.Drawing.GraphicsUnit.Pixel)) {
        foreach (Rect r in blank) {
          g.FillRectangle(fill, r.L - area.L, r.T - area.T, r.R - r.L, r.B - r.T);
          g.DrawString("Hidden by SideKick", font, ink, Math.Max(r.L - area.L, 0) + 16, Math.Max(r.T - area.T, 0) + 16);
        }
      }
      int width = Math.Min(w, maxWidth), height = (int)Math.Round((double)t * width / w);
      using (System.Drawing.Bitmap small = new System.Drawing.Bitmap(width, height))
      using (System.Drawing.Graphics shrink = System.Drawing.Graphics.FromImage(small))
      using (MemoryStream png = new MemoryStream()) {
        shrink.InterpolationMode = System.Drawing.Drawing2D.InterpolationMode.HighQualityBicubic;
        shrink.DrawImage(full, 0, 0, width, height);
        small.Save(png, System.Drawing.Imaging.ImageFormat.Png);
        return display + "," + monitors.Count + "," + area.L + "," + area.T + "," + w + "," + t + "," + width + "," + height + ";"
          + Convert.ToBase64String(Encoding.UTF8.GetBytes(string.Join("?", rows))) + ";" + Convert.ToBase64String(png.ToArray());
      }
    }
  }
  // Whether a window is drawn by a web engine, itself or in a window inside it.
  public static bool IsWebBased(long window) {
    IntPtr top = new IntPtr(window);
    if (ClassOf(top).StartsWith("Chrome_")) return true;
    bool found = false;
    EnumChildWindows(top, delegate(IntPtr c, IntPtr l) {
      found = ClassOf(c).StartsWith("Chrome_");
      return !found;
    }, IntPtr.Zero);
    return found;
  }
  // Presses a control by what it is, which needs no focus and works whatever covers the app. The first
  // of its actions it takes. Two alike in the same place are one thing to a person, so either will do.
  // Past the wait it counts as sent once it has begun: an app can sit on a press, and it may still land.
  public static bool PressControl(long window, string name, int x, int y, int w, int t, string actions) {
    bool began = false, pressed = false;
    System.Threading.Thread work = new System.Threading.Thread(delegate() {
      try {
        AutomationElement root = AutomationElement.FromHandle(new IntPtr(window));
        foreach (AutomationElement found in root.FindAll(TreeScope.Descendants, new PropertyCondition(AutomationElement.NameProperty, name))) {
          System.Windows.Rect r = found.Current.BoundingRectangle;
          if (Math.Abs(r.X - x) > 3 || Math.Abs(r.Y - y) > 3 || Math.Abs(r.Width - w) > 3 || Math.Abs(r.Height - t) > 3) continue;
          foreach (string action in actions.Split(',')) {
            object p;
            if (action == "invoke" && found.TryGetCurrentPattern(InvokePattern.Pattern, out p)) { began = true; ((InvokePattern)p).Invoke(); pressed = true; return; }
            if (action == "toggle" && found.TryGetCurrentPattern(TogglePattern.Pattern, out p)) { began = true; ((TogglePattern)p).Toggle(); pressed = true; return; }
            if (action == "select" && found.TryGetCurrentPattern(SelectionItemPattern.Pattern, out p)) { began = true; ((SelectionItemPattern)p).Select(); pressed = true; return; }
            if (action == "expand" && found.TryGetCurrentPattern(ExpandCollapsePattern.Pattern, out p)) {
              began = true;
              ExpandCollapsePattern opens = (ExpandCollapsePattern)p;
              if (opens.Current.ExpandCollapseState == ExpandCollapseState.Collapsed) opens.Expand(); else opens.Collapse();
              pressed = true;
              return;
            }
          }
        }
      } catch { }
    });
    work.IsBackground = true;
    work.Start();
    work.Join(6000);
    return pressed || began;
  }
  // "x,y,width,height,e or c,name" for each control that can open and close. A stuck app must
  // not hold up every other request here, so it answers with what it has in time, which may be nothing.
  public static string ExpandStates(long window) {
    string states = "";
    System.Threading.Thread work = new System.Threading.Thread(delegate() {
      try {
        AutomationElement root = AutomationElement.FromHandle(new IntPtr(window));
        CacheRequest cache = new CacheRequest();
        cache.AutomationElementMode = AutomationElementMode.None;
        cache.Add(AutomationElement.BoundingRectangleProperty);
        cache.Add(AutomationElement.NameProperty);
        cache.Add(ExpandCollapsePattern.ExpandCollapseStateProperty);
        AutomationElementCollection all;
        using (cache.Activate()) all = root.FindAll(TreeScope.Descendants, new PropertyCondition(AutomationElement.IsExpandCollapsePatternAvailableProperty, true));
        List<string> rows = new List<string>();
        foreach (AutomationElement found in all) {
          object state = found.GetCachedPropertyValue(ExpandCollapsePattern.ExpandCollapseStateProperty);
          if (!(state is ExpandCollapseState)) continue;
          ExpandCollapseState now = (ExpandCollapseState)state;
          if (now == ExpandCollapseState.LeafNode) continue;
          System.Windows.Rect r = (System.Windows.Rect)found.GetCachedPropertyValue(AutomationElement.BoundingRectangleProperty);
          rows.Add((int)r.X + "," + (int)r.Y + "," + (int)r.Width + "," + (int)r.Height + "," + (now == ExpandCollapseState.Collapsed ? "c" : "e") + "," + ((string)found.GetCachedPropertyValue(AutomationElement.NameProperty)).Replace('\r', ' ').Replace('\n', ' '));
        }
        states = string.Join("\u0001", rows);
      } catch { }
    });
    work.IsBackground = true;
    work.Start();
    work.Join(1500);
    return states;
  }
  // Whether a window of another app is on top at a point. With the app in front, a real click still
  // lands on an always-on-top window there, and that app was never given to the agent.
  public static bool OtherAppAt(long window, int x, int y) {
    IntPtr top = new IntPtr(window);
    IntPtr at = WindowFromPoint(new Point(x, y));
    if (at == IntPtr.Zero) return false;
    IntPtr root = GetAncestor(at, 2);
    if (root == top) return false;
    uint owner = OwnerOf(root);
    IntPtr storeApp = StoreAppWindow(top);
    return owner != OwnerOf(top) && (storeApp == IntPtr.Zero || owner != OwnerOf(storeApp));
  }
  public static long Front() { return GetForegroundWindow().ToInt64(); }
  public static bool Restore(long window) {
    IntPtr h = new IntPtr(window);
    uint me = GetCurrentThreadId();
    uint front = GetWindowThreadProcessId(GetForegroundWindow(), IntPtr.Zero);
    uint target = GetWindowThreadProcessId(h, IntPtr.Zero);
    AttachThreadInput(me, front, true);
    AttachThreadInput(me, target, true);
    BringWindowToTop(h);
    bool done = SetForegroundWindow(h);
    AttachThreadInput(me, target, false);
    AttachThreadInput(me, front, false);
    return done;
  }
  public static bool Visible(long window) {
    IntPtr h = new IntPtr(window);
    Rect r;
    if (!IsWindowVisible(h) || IsIconic(h) || !GetWindowRect(h, out r)) return false;
    int w = r.R - r.L, t = r.B - r.T, seen = 0;
    double[][] spots = { new[] { .5, .5 }, new[] { .2, .2 }, new[] { .8, .2 }, new[] { .2, .8 }, new[] { .8, .8 } };
    foreach (double[] s in spots) {
      Point p = new Point(r.L + (int)(w * s[0]), r.T + (int)(t * s[1]));
      if (GetAncestor(WindowFromPoint(p), 2) == h) seen++;
    }
    return seen >= 2;
  }
}
