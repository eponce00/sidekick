using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;

internal static partial class SideKickWindows {
  delegate bool EnumProc(IntPtr h, IntPtr l);
  [StructLayout(LayoutKind.Sequential)] public struct Rect { public int L, T, R, B; }
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr p, EnumProc f, IntPtr l);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out Rect r);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc f, IntPtr l);
  [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr h, uint c);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);
  [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint a, bool i, uint p);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool QueryFullProcessImageName(IntPtr h, uint f, StringBuilder s, ref uint n);
  static string ClassOf(IntPtr h) {
    StringBuilder s = new StringBuilder(128);
    GetClassName(h, s, 128);
    return s.ToString();
  }
  // The largest one: a browser keeps a page window for each of its other tabs too, so those must
  // also show. WhatsApp's input window counts as hidden and still takes the wheel.
  static IntPtr Child(IntPtr top, string name) {
    IntPtr found = IntPtr.Zero;
    long largest = -1;
    EnumChildWindows(top, delegate(IntPtr c, IntPtr l) {
      Rect r;
      if (ClassOf(c) == name && (IsWindowVisible(c) || name != "Chrome_RenderWidgetHostHWND") && GetWindowRect(c, out r)) {
        long area = (long)(r.R - r.L) * (r.B - r.T);
        if (area > largest) { largest = area; found = c; }
      }
      return true;
    }, IntPtr.Zero);
    return found;
  }
  // A Store app's window belongs to a shared host, and the app itself draws in a window inside it.
  static IntPtr StoreAppWindow(IntPtr frame) {
    return ClassOf(frame) == "ApplicationFrameWindow" ? Child(frame, "Windows.UI.Core.CoreWindow") : IntPtr.Zero;
  }
  static uint OwnerOf(IntPtr h) {
    uint pid;
    GetWindowThreadProcessId(h, out pid);
    return pid;
  }
  public static string PathOf(uint pid) {
    IntPtr process = OpenProcess(0x1000, false, pid);
    if (process == IntPtr.Zero) return null;
    StringBuilder path = new StringBuilder(1024);
    uint size = 1024;
    bool found = QueryFullProcessImageName(process, 0, path, ref size);
    CloseHandle(process);
    return found ? path.ToString() : null;
  }
}
