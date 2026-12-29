using System;
using System.Diagnostics;
using System.IO;
using System.Text;
using System.Web.Script.Serialization;
using System.Windows.Automation;

internal static partial class SideKickWindows {
  // This is a closed protocol. Neither scripts nor method names are evaluated.
  sealed class Request {
    public string op { get; set; }
    public string text { get; set; }
    public string path { get; set; }
    public string args { get; set; }
    public string button { get; set; }
    public string label { get; set; }
    public string actions { get; set; }
    public string hidden { get; set; }
    public long window { get; set; }
    public long sequence { get; set; }
    public uint pid { get; set; }
    public int vk { get; set; }
    public int ticks { get; set; }
    public int x { get; set; }
    public int y { get; set; }
    public int width { get; set; }
    public int height { get; set; }
    public int display { get; set; }
    public int maxWidth { get; set; }
    public bool down { get; set; }
    public bool evenPrivate { get; set; }
    public bool notForHistory { get; set; }
  }

  static object Dispatch(Request c) {
    switch (c.op) {
      case "text": return SendText(c.window, c.text);
      case "key": return SendKey(c.window, c.vk);
      case "wheel": return SendWheel(c.window, c.down, c.ticks, c.x, c.y);
      case "restore": return Restore(c.window);
      case "visible": return Visible(c.window);
      case "front": return Front();
      case "windows": return WindowsOf(c.pid);
      case "path": return PathOf(c.pid);
      case "ownedBy": return OwnedBy(c.window);
      case "close": return CloseWindow(c.window);
      case "popups": return Popups(c.window);
      case "pointer": return Pointer();
      case "pointerTo": return PointerTo(c.x, c.y);
      case "mouseButton": return MouseButton(c.button, c.down);
      case "keyState": return KeyState(c.vk, c.down);
      case "clipboardInfo": return ClipboardInfo();
      case "clipboardText": return ClipboardText(c.evenPrivate);
      case "clipboardWrite": return ClipboardWrite(c.text, c.notForHistory);
      case "clipboardSave": return ClipboardSave();
      case "clipboardRestore": return ClipboardRestore(c.sequence);
      case "screen": return Screen(c.display, c.maxWidth, c.hidden);
      case "restoreBehind": return RestoreBehind(c.pid);
      case "minimizeAgain": return MinimizeAgain(c.window);
      case "ignoresClicks": return IgnoresPostedClicks(c.window);
      case "webBased": return IsWebBased(c.window);
      case "press": return PressControl(c.window, c.label, c.x, c.y, c.width, c.height, c.actions);
      case "expandStates": return ExpandStates(c.window);
      case "otherAppAt": return OtherAppAt(c.window, c.x, c.y);
      case "clipboardForget":
        ClipboardForget();
        return true;
      case "start":
        var info = new ProcessStartInfo(c.path) { UseShellExecute = true, Arguments = c.args ?? "" };
        if (!System.Text.RegularExpressions.Regex.IsMatch(c.path, @"^shell:AppsFolder\\[\w.-]+![\w.-]+\z")) {
          if (!Path.IsPathRooted(c.path) || !c.path.EndsWith(".exe", StringComparison.OrdinalIgnoreCase)) return false;
          info.WorkingDirectory = Path.GetDirectoryName(c.path);
        }
        using (var app = Process.Start(info)) {
          if (app == null) return true;
          return app.Id;
        }
      case "at":
        var element = AutomationElement.FromPoint(new System.Windows.Point(c.x, c.y)).Current;
        if (element.ProcessId != c.pid) return "-";
        return element.ControlType.ProgrammaticName.Replace("ControlType.", "") + " " + element.Name;
      default: return false;
    }
  }

  [STAThread]
  static void Main() {
    SetProcessDPIAware();
    Console.InputEncoding = Console.OutputEncoding = new UTF8Encoding(false);
    var json = new JavaScriptSerializer();
    try {
      string line;
      while ((line = Console.ReadLine()) != null) {
        string answer;
        try {
          var value = Dispatch(json.Deserialize<Request>(line));
          answer = value is bool ? ((bool)value ? "yes" : "no") : Convert.ToString(value);
        } catch { answer = "no"; }
        Console.WriteLine(answer.Replace('\r', ' ').Replace('\n', ' '));
      }
    } finally { LetGoOfEverything(); }
  }
}
