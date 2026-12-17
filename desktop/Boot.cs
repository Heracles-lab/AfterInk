using System;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Windows.Forms;

[assembly:AssemblyTitle("AfterInk")]
[assembly:AssemblyProduct("AfterInk")]
[assembly:AssemblyVersion("0.2.0.0")]
[assembly:AssemblyInformationalVersion("0.2.0")]
class Boot {
    [STAThread]
    static void Main() {
        try {
            string home = Environment.GetEnvironmentVariable("JIAOZI_HOME") ??
#if WRITER
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "AfterInk", "Writer");
#else
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Jiaozi");
#endif
            home = Path.GetFullPath(home);
            Directory.CreateDirectory(home);
            var app = Assembly.GetExecutingAssembly();
            var resource = app.GetManifestResourceNames()[0];
            var dest = Path.Combine(home, resource);
            if (!Directory.Exists(dest)) {
                string temp = Path.Combine(home, Guid.NewGuid().ToString("N"));
                using (var data = app.GetManifestResourceStream(resource))
                using (var zip = new ZipArchive(data, ZipArchiveMode.Read))
                    zip.ExtractToDirectory(temp);
                try { Directory.Move(temp, dest); }
                catch (IOException) { if (!Directory.Exists(dest)) throw; }
            }
            var psi = new ProcessStartInfo(Path.Combine(dest, "Editor.exe"));
            psi.WorkingDirectory = dest;
            psi.UseShellExecute = false;
            psi.EnvironmentVariables["JIAOZI_HOME"] = home;
            Process.Start(psi);
        } catch (Exception e) {
            MessageBox.Show("无法启动 AfterInk。\n"+e.Message,"AfterInk",MessageBoxButtons.OK,MessageBoxIcon.Error);
        }
    }
}
