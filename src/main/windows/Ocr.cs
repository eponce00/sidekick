using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;
using System.Web.Script.Serialization;
using Windows.Graphics.Imaging;
using Windows.Media.Ocr;
using Windows.Storage;

internal static class Ocr {
  static T Await<T>(Windows.Foundation.IAsyncOperation<T> operation) {
    var done = new System.Threading.Tasks.TaskCompletionSource<T>();
    operation.Completed = (op, status) => {
      try { done.SetResult(op.GetResults()); }
      catch (Exception error) { done.SetException(error); }
    };
    return done.Task.GetAwaiter().GetResult();
  }

  static int Main() {
    Console.InputEncoding = Console.OutputEncoding = new UTF8Encoding(false);
    try {
      var json = new JavaScriptSerializer { MaxJsonLength = 16 * 1024 * 1024 };
      var paths = json.Deserialize<string[]>(Console.ReadLine());
      var engine = OcrEngine.TryCreateFromUserProfileLanguages();
      if (engine == null) {
        foreach (var language in OcrEngine.AvailableRecognizerLanguages) {
          engine = OcrEngine.TryCreateFromLanguage(language);
          if (engine != null) break;
        }
      }
      if (engine == null) {
        Console.WriteLine("{\"unavailable\":true}");
        return 0;
      }
      var texts = new List<string>();
      foreach (var path in paths) {
        var file = Await(StorageFile.GetFileFromPathAsync(path));
        using (var stream = Await(file.OpenAsync(FileAccessMode.Read))) {
          var decoder = Await(BitmapDecoder.CreateAsync(stream));
          using (var bitmap = Await(decoder.GetSoftwareBitmapAsync())) {
            var result = Await(engine.RecognizeAsync(bitmap));
            texts.Add(string.Join("\n", result.Lines.Select(line => line.Text)));
          }
        }
      }
      Console.WriteLine(json.Serialize(new { texts }));
      return 0;
    } catch { return 1; }
  }
}
