using System;
using System.IO;
using System.Linq;
using System.Web.Script.Serialization;
using System.Xml;
using System.Xml.Linq;
using Windows.Management.Deployment;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;

internal static partial class SideKickWindows {
  // Each process with a visible window nothing owns, as "pid|path", joined by a mark no path can hold.
  public static string Apps() {
    System.Collections.Generic.Dictionary<uint, string> paths = new System.Collections.Generic.Dictionary<uint, string>();
    var visible = new HashSet<uint>();
    EnumWindows(delegate(IntPtr h, IntPtr l) {
      if (!IsWindowVisible(h) || GetWindow(h, 4) != IntPtr.Zero) return true;
      IntPtr storeApp = StoreAppWindow(h);
      uint pid = OwnerOf(storeApp != IntPtr.Zero ? storeApp : h);
      if (!IsIconic(h)) visible.Add(pid);
      if (!paths.ContainsKey(pid)) {
        string path = PathOf(pid);
        if (path != null) paths[pid] = path;
      }
      return true;
    }, IntPtr.Zero);
    StringBuilder all = new StringBuilder();
    foreach (var app in paths.OrderByDescending(pair => visible.Contains(pair.Key)))
      all.Append(app.Key).Append('|').Append(app.Value).Append('?');
    return all.ToString();
  }

  // Only enumerate Store identities. Never invoke shell verbs or open the entries.
  static string StoreApps() {
    dynamic shell = Activator.CreateInstance(Type.GetTypeFromProgID("Shell.Application", true));
    var entries = new List<object>();
    foreach (dynamic entry in shell.NameSpace("shell:AppsFolder").Items()) {
      string id = entry.Path;
      if (!string.IsNullOrEmpty(id) && id.Contains("!"))
        entries.Add(new { Name = (string)entry.Name, AppID = id });
    }
    return new JavaScriptSerializer().Serialize(entries);
  }

  static string Executable(string appId) {
    var parts = appId.Split('!');
    if (parts.Length != 2) return "";
    var manager = new PackageManager();
    foreach (var package in manager.FindPackagesForUser("", parts[0])) {
      if (package.Id.FamilyName != parts[0] || package.IsFramework || package.IsResourcePackage) continue;
      var root = Path.GetFullPath(package.InstalledLocation.Path) + Path.DirectorySeparatorChar;
      using (var reader = XmlReader.Create(Path.Combine(root, "AppxManifest.xml"),
        new XmlReaderSettings { DtdProcessing = DtdProcessing.Prohibit, XmlResolver = null })) {
        var manifest = XDocument.Load(reader);
        XNamespace ns = manifest.Root.Name.Namespace;
        var app = manifest.Root.Elements(ns+"Applications").Elements(ns+"Application")
          .FirstOrDefault(item => (string)item.Attribute("Id") == parts[1]);
        if (app == null) continue;
        string file = (string)app.Attribute("Executable");
        if (string.IsNullOrEmpty(file) || Path.IsPathRooted(file)) continue;
        string path = Path.GetFullPath(Path.Combine(root, file));
        if (path.StartsWith(root, StringComparison.OrdinalIgnoreCase) &&
            path.EndsWith(".exe", StringComparison.OrdinalIgnoreCase) && File.Exists(path)) return path;
      }
    }
    return "";
  }

  static void ReadShortcuts(string folder, dynamic shell, List<object> entries) {
    if (string.IsNullOrEmpty(folder)) return;
    try {
      foreach (string path in Directory.EnumerateFileSystemEntries(folder)) {
        var attributes = File.GetAttributes(path);
        if ((attributes & FileAttributes.ReparsePoint) != 0) continue;
        if ((attributes & FileAttributes.Directory) != 0) {
          ReadShortcuts(path, shell, entries);
        } else if (path.EndsWith(".lnk", StringComparison.OrdinalIgnoreCase)) {
          try {
            string target = shell.CreateShortcut(path).TargetPath;
            if (target != null && System.Text.RegularExpressions.Regex.IsMatch(target, @"^[A-Za-z]:\\.+\.exe$", System.Text.RegularExpressions.RegexOptions.IgnoreCase))
              entries.Add(new { Name = Path.GetFileNameWithoutExtension(path), Path = target });
          } catch (COMException) { }
        }
      }
    } catch (IOException) { } catch (UnauthorizedAccessException) { }
  }

  static string Shortcuts() {
    object shell = Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell", true));
    var entries = new List<object>();
    ReadShortcuts(Environment.GetFolderPath(Environment.SpecialFolder.CommonPrograms), shell, entries);
    ReadShortcuts(Environment.GetFolderPath(Environment.SpecialFolder.Programs), shell, entries);
    return new JavaScriptSerializer().Serialize(entries);
  }

  // No command lines or executable names are needed to track command descendants.
  static void Processes() {
    using (var search = new System.Management.ManagementObjectSearcher(
      "SELECT ProcessId, ParentProcessId, CreationDate FROM Win32_Process"))
    using (var rows = search.Get()) {
      foreach (System.Management.ManagementObject row in rows) {
        string date = row["CreationDate"] as string;
        if (string.IsNullOrEmpty(date)) continue;
        var created = System.Management.ManagementDateTimeConverter.ToDateTime(date);
        Console.WriteLine("{0} {1} {2}", row["ProcessId"], row["ParentProcessId"],
          new DateTimeOffset(created).ToUnixTimeMilliseconds());
      }
    }
  }

  [STAThread]
  static int Main(string[] args) {
    if (args.Length != 1) return 1;
    Console.InputEncoding = Console.OutputEncoding = new UTF8Encoding(false);
    try {
      switch (args[0]) {
        case "processes": Processes(); break;
        case "shortcuts": Console.Write(Shortcuts()); break;
        case "running": Console.Write(Apps()); break;
        case "installed": Console.Write(StoreApps()); break;
        case "resolve": Console.Write(Executable(Console.ReadLine())); break;
        default: return 1;
      }
      return 0;
    } catch { return 1; }
  }
}
